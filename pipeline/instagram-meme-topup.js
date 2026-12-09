'use strict';
// Explicit once-per-scan-day recovery of unfilled review slots. Never resets
// a prior run or invents source activity. The ordinary budget guards apply.
const {prepareMeme}=require('./instagram-meme-prepare');
const {nextDate,makeCanSpend}=require('./instagram-meme-batch');
const {DEFAULT_SLOTS,utcForPhoenix}=require('./instagram-meme-slate');
async function runMemeTopup({report,day,query,channel,submittedBy,env=process.env,prepare=prepareMeme}) {
 if(env.INSTAGRAM_MEME_TOPUP_DATE!==day || !Array.isArray(report?.candidates) || typeof query!=='function' || !channel || !/^\d{17,20}$/.test(submittedBy||'') || !env.OPENAI_API_KEY) throw new Error('Private meme top-up setup incomplete');
 const tomorrow=nextDate(day);
 // Do not race or replace the ordinary preparation run.
 const priorRun=await query("SELECT status FROM instagram_meme_preparation_runs WHERE phoenix_date=$1",[day]);
 if(priorRun?.rows?.[0]?.status!=='completed')return {status:'original_not_complete',day};
 const claim=await query("INSERT INTO instagram_meme_topup_runs(phoenix_date,status) VALUES ($1,'running') ON CONFLICT DO NOTHING RETURNING phoenix_date",[day]);
 if(!claim?.rows?.length)return {status:'already_attempted',day};
 const outcomes=[];
 try {
  const ids=report.candidates.map(c=>c.sourceId).filter(id=>/^\d{5,32}$/.test(id||''));
  const previous=await query('SELECT source_id FROM instagram_meme_reviews WHERE source_id = ANY($1::text[])',[ids]);
  if(!previous)throw new Error('Review database unavailable');
  const used=new Set(previous.rows.map(r=>r.source_id));
  const candidates=report.candidates.filter(c=>c.mediaAvailable===true && c.views>=150000 && c.likes>=10000 && c.comments>=1000 && /^\d{5,32}$/.test(c.sourceId||'') && Number.isFinite(c.interactionsPerFollower) && !used.has(c.sourceId));
  const slots=DEFAULT_SLOTS.map(slot=>utcForPhoenix(tomorrow,slot)),canSpend=makeCanSpend(query);
  for(const candidate of candidates) {
   if(outcomes.length>=20)break;
   const occupied=await query("SELECT scheduled_at FROM instagram_meme_reviews WHERE scheduled_at = ANY($1::timestamptz[]) AND status IN ('preparing','pending','approved')",[slots]);
   if(!occupied)throw new Error('Review database unavailable');
   const taken=new Set(occupied.rows.map(r=>new Date(r.scheduled_at).toISOString()));
   const scheduledAt=slots.find(slot=>!taken.has(slot));if(!scheduledAt)break;
   if(used.has(candidate.sourceId))continue;used.add(candidate.sourceId);
   const result=await prepare({candidate,scheduledAt,env,query,channel,submittedBy,canSpend});
   outcomes.push({sourceId:candidate.sourceId,status:result.status,reason:result.reason||null,messageId:result.messageId||null});
   if(result.reason==='budget_unavailable')break;
  }
  await query("UPDATE instagram_meme_topup_runs SET status='completed',completed_at=now(),result=$2::jsonb WHERE phoenix_date=$1 AND status='running'",[day,JSON.stringify(outcomes)]);
  return {status:'completed',day,reviewCards:outcomes.filter(x=>x.status==='pending').length,held:outcomes.filter(x=>x.status!=='pending').length};
 } catch {
  await query("UPDATE instagram_meme_topup_runs SET status='failed',completed_at=now() WHERE phoenix_date=$1 AND status='running'",[day]);
  throw new Error('Instagram meme top-up failed; check private receipts before retrying');
 }
}
module.exports={runMemeTopup};
