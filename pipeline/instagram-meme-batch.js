'use strict';
// Private drafts only: each review is an exact MP4, and approval is a receipt,
// not publication. One durable run per scan date prevents duplicate sends.
const {prepareMeme}=require('./instagram-meme-prepare');
const {DEFAULT_SLOTS,utcForPhoenix}=require('./instagram-meme-slate');
function nextDate(day){if(!/^\d{4}-\d{2}-\d{2}$/.test(day))throw new Error('Invalid scan date');const d=new Date(`${day}T00:00:00Z`);if(!Number.isFinite(d.valueOf())||d.toISOString().slice(0,10)!==day)throw new Error('Invalid scan date');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);}
function makeCanSpend(query){return async()=>{const r=await query("SELECT COUNT(*)::int AS count FROM extraction_runs WHERE prompt_version IN ('instagram-meme-frames-v1','instagram-meme-caption-v2','instagram-meme-caption-v3') AND started_at >= date_trunc('day',NOW() AT TIME ZONE 'America/Phoenix') AT TIME ZONE 'America/Phoenix'");return Boolean(r && Number(r.rows?.[0]?.count)<12);};}
async function runMemeBatch({report,day,query,channel,submittedBy,env=process.env,prepare=prepareMeme}){
 if(report?.dailyDraft && env.AUTO_POST==='true'){
   return require('./daily-reel').deliver(report.dailyDraft,day,channel,env);
 }
 if(!Array.isArray(report?.candidates)||typeof query!=='function'||!channel||!/^\d{17,20}$/.test(submittedBy||''))throw new Error('Private meme batch setup incomplete');
 const tomorrow=nextDate(day);
 const claim=await query("INSERT INTO instagram_meme_preparation_runs (phoenix_date,status) VALUES ($1,'running') ON CONFLICT (phoenix_date) DO NOTHING RETURNING phoenix_date",[day]);
 if(!claim?.rows?.length)return {status:'already_attempted',day};
 const outcomes=[];
 try{
  const ids=report.candidates.map(c=>c.sourceId).filter(id=>/^\d{5,32}$/.test(id||''));
  const prior=await query('SELECT source_id FROM instagram_meme_reviews WHERE source_id = ANY($1::text[])',[ids]);
  if(!prior) throw new Error('Review database unavailable');
  const used=new Set(prior.rows.map(r=>r.source_id));
  const candidates=report.candidates.filter(c=>c.mediaAvailable===true && c.views>=150000 && c.likes>=10000 && c.comments>=1000 && /^\d{5,32}$/.test(c.sourceId||'') && Number.isFinite(c.interactionsPerFollower) && !used.has(c.sourceId));
  // The scanner already sorts by actual interactions/followers. Twelve model
  // calls per Phoenix day is an additional cap, alongside the existing budget.
  const canSpend=makeCanSpend(query);
  for(const candidate of candidates){
   const ready=outcomes.filter(x=>x.status==='pending').length;
   if(ready>=4 || outcomes.length>=20)break;
   if(used.has(candidate.sourceId))continue;
   used.add(candidate.sourceId);
   const scheduledAt=utcForPhoenix(tomorrow,DEFAULT_SLOTS[ready]);
   const result=await prepare({candidate,scheduledAt,env,query,channel,submittedBy,canSpend});
   outcomes.push({sourceId:candidate.sourceId,status:result.status,reason:result.reason||null,messageId:result.messageId||null});
   if(result.reason==='budget_unavailable')break;
  }
  await query("UPDATE instagram_meme_preparation_runs SET status='completed',completed_at=now(),result=$2::jsonb WHERE phoenix_date=$1 AND status='running'",[day,JSON.stringify(outcomes)]);
  return {status:'completed',day,reviewCards:outcomes.filter(x=>x.status==='pending').length,held:outcomes.filter(x=>x.status!=='pending').length};
 }catch{
  await query("UPDATE instagram_meme_preparation_runs SET status='failed',completed_at=now() WHERE phoenix_date=$1 AND status='running'",[day]);
  throw new Error('Instagram meme preparation failed; check private receipts before retrying');
 }
}
module.exports={nextDate,makeCanSpend,runMemeBatch};
