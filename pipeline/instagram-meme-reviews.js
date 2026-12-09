'use strict';

const { memeReviewPayload } = require('../bot/lib/instagram-meme-review');

function reviewDigest(draft) {
  const payload = memeReviewPayload(draft);
  return { payload, digest: payload.components[0].components[0].custom_id.split(':').at(-1) };
}
async function qualifiedSource(query, sourceId, permalink) {
  const scans = await query(`SELECT report FROM instagram_meme_discovery_runs
    WHERE completed_at >= now() - interval '7 days' AND status IN ('complete','partial')
    ORDER BY completed_at DESC LIMIT 7`);
  return (scans?.rows || []).some(row => row.report?.candidates?.some(candidate =>
    candidate.sourceId === sourceId && candidate.permalink === permalink &&
    candidate.mediaAvailable === true && candidate.views >= 150000 && candidate.likes >= 10000 && candidate.comments >= 1000));
}
async function sendMemeReview({ draft, channel, query, submittedBy, fetchImpl = fetch }) {
  if (!channel || typeof channel.send !== 'function' || typeof query !== 'function' || !/^\d{17,20}$/.test(submittedBy || ''))
    throw new Error('Missing private review channel, database, or submitter');
  const { digest } = reviewDigest(draft);
  if (!await qualifiedSource(query, draft.sourceId, draft.permalink))
    throw new Error('Source was not verified in a recent real Meta scan with a retrievable video');
  const claim = await query(`INSERT INTO instagram_meme_reviews
    (source_id,source_permalink,digest,caption,scheduled_at,status,submitted_by,scheduled_at_text)
    VALUES ($1,$2,$3,$4,$5,'preparing',$6,$7)
    ON CONFLICT (source_id) DO NOTHING RETURNING source_id`,
  [draft.sourceId,draft.permalink,digest,draft.caption,draft.scheduledAt,submittedBy,draft.scheduledAt]);
  if (!claim?.rows?.length) return { status:'duplicate' };
  try {
    // The owner cannot approve until the exact Discord-delivered bytes have
    // been fetched and their fingerprint durably committed.
    const disabled = memeReviewPayload(draft, true);
    const message = await channel.send(disabled);
    const files = [...(message.attachments?.values() || [])];
    if (files.length !== 1 || files[0].name !== 'instagram-meme.mp4' || !Number.isSafeInteger(files[0].size) || files[0].size < 1 || files[0].size > 20*1024*1024) throw new Error('Invalid delivered attachment');
    const url = new URL(files[0].url);
    if (url.protocol !== 'https:' || url.hostname !== 'cdn.discordapp.com' || url.username || url.password || url.port || !new RegExp(`^/attachments/${channel.id}/\\d{17,20}/instagram-meme\\.mp4$`).test(url.pathname)) throw new Error('Invalid delivered attachment URL');
    const response = await fetchImpl(url, {redirect:'error',signal:AbortSignal.timeout(30000)});
    if (!response.ok || Number(response.headers.get('content-length') || 0) > 20*1024*1024) throw new Error('Delivered attachment unavailable');
    const delivered = Buffer.from(await response.arrayBuffer());
    if (delivered.length !== files[0].size) throw new Error('Delivered attachment incomplete');
    const actual = reviewDigest({...draft,video:delivered});
    const persisted = await query(`UPDATE instagram_meme_reviews SET digest=$2,discord_channel_id=$3,discord_message_id=$4,status='pending'
      WHERE source_id=$1 AND status='preparing' RETURNING source_id`, [draft.sourceId,actual.digest,channel.id,message.id]);
    if (!persisted?.rows?.length) throw new Error('Review receipt unavailable');
    await message.edit({embeds:actual.payload.embeds,components:actual.payload.components,allowedMentions:{parse:[]}});
    return { status:'pending', messageId:message.id, channelId:channel.id };
  } catch (error) {
    await query(`UPDATE instagram_meme_reviews SET status='failed' WHERE source_id=$1 AND status IN ('preparing','pending')`, [draft.sourceId]);
    throw new Error('Private review delivery failed; no Instagram Reel was posted');
  }
}
async function decideMemeReview({ query, action, sourceId, digest, channelId, messageId, actorId }) {
  if (!['approve','reject'].includes(action) || !/^\d{5,32}$/.test(sourceId || '') ||
      !/^[a-f0-9]{16}$/.test(digest || '') || !/^\d{17,20}$/.test(channelId || '') ||
      !/^\d{17,20}$/.test(messageId || '') || !/^\d{17,20}$/.test(actorId || ''))
    throw new Error('Invalid Instagram meme decision');
  const status = action === 'approve' ? 'approved' : 'rejected';
  const result = await query(`UPDATE instagram_meme_reviews SET status=$1,decided_by=$2,decided_at=now()
    WHERE source_id=$3 AND digest=$4 AND discord_channel_id=$5 AND discord_message_id=$6
      AND status='pending' RETURNING source_id,status`,
  [status,actorId,sourceId,digest,channelId,messageId]);
  return result?.rows?.[0] || null;
}
module.exports = { reviewDigest, qualifiedSource, sendMemeReview, decideMemeReview };
