'use strict';

// A read-only source scan. It never downloads a clip, queues a review card,
// schedules a post, or calls Instagram's publishing API.
const fs = require('node:fs/promises');
const path = require('node:path');
const { scanAccounts } = require('./instagram-reel-discovery');

const ACCOUNTS = path.join(__dirname, '..', 'data', 'instagram', 'source-accounts.txt');
function phoenixDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
function phoenixHour(now = new Date()) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Phoenix', hour: '2-digit', hourCycle: 'h23' }).format(now));
}
function enabled(env) {
  return env.INSTAGRAM_MEME_DISCOVERY_ENABLED === 'true' && Boolean(env.INSTAGRAM_DISCOVERY_TOKEN && env.INSTAGRAM_DISCOVERY_ACCOUNT_ID && env.DATABASE_URL);
}
async function runNightly({ env = process.env, now = new Date(), query, readFile = fs.readFile, scan = scanAccounts } = {}) {
  if (!enabled(env)) return { status: 'disabled_or_missing_credential' };
  if (typeof query !== 'function') throw new Error('Durable database is required for Instagram discovery');
  const day = phoenixDate(now);
  const claimed = await query(`INSERT INTO instagram_meme_discovery_runs (phoenix_date,status)
    VALUES ($1,'running') ON CONFLICT (phoenix_date) DO NOTHING RETURNING phoenix_date`, [day]);
  if (!claimed?.rows?.length) return { status: 'already_attempted', day };
  try {
    const text = await readFile(ACCOUNTS, 'utf8');
    const report = await scan({ text, accessToken: env.INSTAGRAM_DISCOVERY_TOKEN,
      accountId: env.INSTAGRAM_DISCOVERY_ACCOUNT_ID, now });
    const attempted = report.accounts.filter(a => a.status !== 'not_scanned').length;
    const status = attempted === report.accounts.length && report.accounts.every(a => a.status === 'complete') ? 'complete' : 'partial';
    // The scanner removes media URLs and credentials before making a report.
    await query(`UPDATE instagram_meme_discovery_runs SET status=$2,completed_at=now(),
      attempted_accounts=$3,eligible_candidates=$4,report=$5::jsonb WHERE phoenix_date=$1`,
    [day, status, attempted, report.candidates.length, JSON.stringify(report)]);
    return { status, day, attempted, total: report.accounts.length, candidates: report.candidates.length };
  } catch (error) {
    await query(`UPDATE instagram_meme_discovery_runs SET status='failed',completed_at=now(),error_code=$2 WHERE phoenix_date=$1`,
      [day, error.code ? String(error.code).slice(0,64) : 'scan_failed']);
    throw new Error('Instagram discovery failed; no credentials or provider responses logged');
  }
}
const {rootFor,slots,gapClear}=require('./reel-slots');
async function draftTick({env,reviewBatch,build,now=new Date(),query,log=console}){
  const day=phoenixDate(now);
  const root=rootFor(env);
  const times=await slots(root,day,env.POSTS_PER_DAY);
  // Prepare ahead of the first slot while the Phoenix caption budget is fresh.
  if(phoenixHour(now)===0 && now.getUTCMinutes()>=5){
    try{await fs.writeFile(path.join(root,day+'.prepare'),'started',{flag:'wx'});}
    catch(e){if(e.code==='EEXIST')return;throw e;}
    for(let i=1;i<=times.length;i++){
      const draft=await build(env,null,i);
      if(!['draft','prepared','already drafted'].includes(draft?.status))
        return {status:'prepared '+(i-1)+' of '+times.length+' • '+(draft?.status||'held')};
    }
    return {status:'prepared'};
  }
  for(const [index,time] of times.entries()){
    if(now.getTime()<time || now.getTime()>=time+15*60000)continue;
    const claim=path.join(root,day+'.'+index+'.attempt');
    try{await fs.writeFile(claim,String(time),{flag:'wx'});}
    catch(e){if(e.code==='EEXIST')return;throw e;}
    const result=await build(env,null,index+1);
    if(env.AUTO_POST!=='true'||!['draft','prepared'].includes(result.status))return result;
    if(!reviewBatch || phoenixDate()!==day || Date.now()>=time+15*60000)return {status:'expired'};
    if(!await gapClear(root,Date.now()))return {status:'gap held'};
    const prior=await query("SELECT 1 FROM instagram_meme_publications WHERE updated_at > NOW() - interval '3 hours' AND status IN ('published','creating','container_created','publishing') LIMIT 1");
    if(!prior?.rows || prior.rows.length)return {status:'prior publication held'};
    try {
      return await reviewBatch({dailyDraft:result.target},day);
    } catch(error) {
      // Discord can be down before the callback reaches the publisher.
      // Per-source claims also protect against a partially completed callback.
      log.warn('Private receipt path unavailable',error.name);
      return require('./reel-publisher').deliver(result.target,day,null,env);
    }
  }
}
function startNightly({env=process.env,reviewBatch,query,log=console}={}){
  if(!enabled(env))return null;
  let busy=false;
  const tick=async()=>{
    if(busy)return;
    busy=true;
    try{
      const result=await draftTick({env,reviewBatch,query,build:require('./daily-reel').daily});
      if(result)log.info('Daily Reel',result.status);
    } catch(error){log.error('Daily Reel held',error.code||error.name);}
    finally{busy=false;}
  };
  void tick();
  return setInterval(tick,60000);
}
module.exports={phoenixDate,phoenixHour,enabled,runNightly,startNightly,draftTick};
