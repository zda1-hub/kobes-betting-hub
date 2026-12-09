'use strict';
// Approved, exact Discord attachments only. An ambiguous write to Meta is held,
// never retried automatically: Meta's publish endpoint has no idempotency key.
const { reviewDigest } = require('./instagram-meme-reviews');
const MAX_BYTES = 20 * 1024 * 1024;
function validId(value) { return /^\d{5,32}$/.test(String(value || '')); }
async function jsonFetch(fetchImpl, url, options) {
  const res = await fetchImpl(url, { ...options, redirect:'error', signal:AbortSignal.timeout(80000) });
  const data = await res.json();
  if (!res.ok || data?.error) throw new Error('provider_rejected');
  return data;
}
async function exactAttachment({ row, client, fetchImpl }) {
  const channel = await client.channels.fetch(row.discord_channel_id, {force:true});
  if (!channel || channel.guildId !== process.env.DISCORD_GUILD_ID || !channel.isTextBased()) throw new Error('review_channel_unavailable');
  const msg = await channel.messages.fetch(row.discord_message_id);
  if (msg.author?.id !== client.user.id || msg.embeds?.[0]?.footer?.text !== `KBH Instagram meme ${row.source_id} ${row.digest}` || msg.embeds?.[0]?.description !== row.caption || msg.embeds?.[0]?.fields?.[0]?.value !== row.source_permalink) throw new Error('review_changed');
  const attachments = [...msg.attachments.values()];
  if (attachments.length !== 1 || attachments[0].name !== 'instagram-meme.mp4' || attachments[0].size < 1 || attachments[0].size > MAX_BYTES) throw new Error('attachment_unavailable');
  const url = new URL(attachments[0].url);
  if (url.protocol !== 'https:' || !['cdn.discordapp.com','media.discordapp.net'].includes(url.hostname)) throw new Error('attachment_invalid');
  const res = await fetchImpl(url, {redirect:'error',signal:AbortSignal.timeout(30000)});
  if (!res.ok || Number(res.headers.get('content-length') || 0) > MAX_BYTES) throw new Error('attachment_unavailable');
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length !== attachments[0].size || bytes.length > MAX_BYTES) throw new Error('attachment_invalid');
  const scheduledAt = row.scheduled_at_text || new Date(row.scheduled_at).toISOString();
  const { digest } = reviewDigest({sourceId:row.source_id,permalink:row.source_permalink,caption:row.caption,scheduledAt,video:bytes});
  if (digest !== row.digest) throw new Error('approval_digest_mismatch');
  return url.toString();
}
async function update(query,id,status,fields={}) {
  await query("UPDATE instagram_meme_publications SET status=$2,container_id=COALESCE($3,container_id),media_id=COALESCE($4,media_id),error_code=$5,updated_at=now() WHERE source_id=$1 AND status IN ('creating','container_created')", [id,status,fields.containerId||null,fields.mediaId||null,fields.error||null]);
}
async function updateReviewMessage(client,row,text) {
  try {
    const channel=await client.channels.fetch(row.discord_channel_id,{force:true});
    if (!channel || channel.guildId!==process.env.DISCORD_GUILD_ID || !channel.isTextBased()) return;
    const msg=await channel.messages.fetch(row.discord_message_id);
    if(msg.author?.id===client.user.id && msg.embeds?.[0]?.footer?.text===`KBH Instagram meme ${row.source_id} ${row.digest}`)
      await msg.edit({content:text,allowedMentions:{parse:[]}});
  } catch {} // The database remains the authoritative receipt.
}
async function meetsThresholds(query,row) {
  const result=await query(`SELECT report FROM instagram_meme_discovery_runs WHERE completed_at >= now() - interval '7 days' AND status IN ('complete','partial') ORDER BY completed_at DESC LIMIT 7`);
  return (result?.rows||[]).some(scan => scan.report?.candidates?.some(c => c.sourceId===row.source_id && c.permalink===row.source_permalink && c.mediaAvailable===true && c.views>=150000 && c.likes>=10000 && c.comments>=1000));
}
async function publishTick({query,client,env,fetchImpl}) {
  // Late approvals are held instead of posting unexpectedly outside their slot.
  const missed=await query(`INSERT INTO instagram_meme_publications(source_id,status,error_code)
    SELECT source_id,'held','missed_scheduled_slot' FROM instagram_meme_reviews
    WHERE status='approved' AND scheduled_at < now() - interval '15 minutes'
    ON CONFLICT DO NOTHING RETURNING source_id`);
  if(missed?.rows?.length) {
    const rows=await query('SELECT * FROM instagram_meme_reviews WHERE source_id = ANY($1::text[])',[missed.rows.map(r=>r.source_id)]);
    for(const row of rows?.rows||[]) await updateReviewMessage(client,row,'Held: approval arrived after the scheduled time. No Reel was posted.');
  }
  await query(`INSERT INTO instagram_meme_publications(source_id,status)
    SELECT source_id,'creating' FROM instagram_meme_reviews
    WHERE status='approved' AND scheduled_at<=now() AND scheduled_at>=now()-interval '15 minutes'
    ON CONFLICT DO NOTHING`);
  const result=await query(`SELECT r.* FROM instagram_meme_reviews r JOIN instagram_meme_publications p USING(source_id)
    WHERE r.status='approved' AND p.status IN ('creating','container_created') ORDER BY r.scheduled_at LIMIT 1`);
  const row=result?.rows?.[0]; if(!row)return 'no_due';
  if (!await meetsThresholds(query,row)) {await update(query,row.source_id,'held',{error:'engagement_threshold_not_met'});await updateReviewMessage(client,row,'Held: this source does not meet the current engagement thresholds. No Reel was published.');return 'held';}
  let videoUrl;
  try {videoUrl=await exactAttachment({row,client,fetchImpl});}
  catch(error){await update(query,row.source_id,'held',{error:String(error.message).slice(0,64)});await updateReviewMessage(client,row,'Held: the reviewed video could not be verified. No new publish attempt was made.');return 'held';}
  let origin;
  try {const u=new URL(env.INSTAGRAM_MEME_WORKER_ORIGIN);if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw new Error();origin=u.origin;}
  catch {await update(query,row.source_id,'held',{error:'worker_origin_invalid'});return 'held';}
  try {
    const response=await jsonFetch(fetchImpl,`${origin}/internal/instagram/approved-meme`,{
      method:'POST',headers:{Authorization:`Bearer ${env.INSTAGRAM_MEME_PUBLISH_SECRET}`,'Content-Type':'application/json'},
      body:JSON.stringify({sourceId:row.source_id,digest:row.digest,videoUrl,caption:row.caption,channelId:row.discord_channel_id})});
    if(response.status==='published' && validId(response.mediaId)){await update(query,row.source_id,'published',{mediaId:response.mediaId});await updateReviewMessage(client,row,`Published on Instagram. Media ID: ${response.mediaId}`);return 'published';}
    if(response.status==='processing'||response.status==='already_reserved'){await update(query,row.source_id,'container_created');return 'processing';}
    await update(query,row.source_id,'held',{error:`worker_${String(response.status||'unknown').slice(0,40)}`});await updateReviewMessage(client,row,'Publishing held. Check the private receipt before retrying; no automatic duplicate attempt will be made.');return 'held';
  } catch { // Worker has its own durable idempotency; a repeated request is safe.
    return 'worker_unavailable';
  }
}
function startMemePublisher({query,client,env=process.env,fetchImpl=fetch,log=console}) {
  if (env.INSTAGRAM_MEME_PUBLISH_ENABLED !== 'true' || !env.INSTAGRAM_MEME_WORKER_ORIGIN || (env.INSTAGRAM_MEME_PUBLISH_SECRET||'').length<32) return null;
  let running=false;
  const tick=async()=>{ if (running) return; running=true; try {
    const status=await publishTick({query,client,env,fetchImpl});
    if (!['no_due','processing'].includes(status)) log.info?.('Instagram meme publishing:',status);
  } catch { log.error?.('Instagram meme publishing needs attention; see private receipt.'); } finally {running=false;} };
  void tick();const timer=setInterval(()=>void tick(),60000);timer.unref();return timer;
}
module.exports={exactAttachment,meetsThresholds,publishTick,startMemePublisher};
