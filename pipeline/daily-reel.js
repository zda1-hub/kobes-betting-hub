'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const {rank,scanPool}=require('./daily-reel-pool');
const {parseAccounts} = require('./instagram-reel-discovery');
const {findSourceVideo,downloadSourceVideo} = require('./instagram-source-media');
const {phoenixDate} = require('./instagram-meme-nightly');

async function daily(env=process.env, reviewed=null,slot=0) {
  const names=parseAccounts(await fs.readFile(path.join(__dirname,'../data/instagram/source-accounts.txt'),'utf8')).valid;
  const selected=names.slice(names.indexOf('barstoolsports'), names.indexOf('ladbible')+1);
  if (selected.length!==20) throw Error('Check Instagram account list');
  const pools = structuredClone(require('./daily-reel-pools.json'));
  // Start with the new comedy accounts on first launch. Subsequent scans resume deferred handles first.
  const pool=[...new Set([...pools.crossNiche.slice(8),...pools.crossNiche,...pools.betting,...selected])];
  const accountId=env.INSTAGRAM_DISCOVERY_ACCOUNT_ID, token=env.INSTAGRAM_DISCOVERY_TOKEN;
  if (!reviewed && (!accountId || !token || !env.OPENAI_API_KEY || !env.DATABASE_URL)) throw Error('Run in the KBH discovery environment');
  const {query}=require('./audit-store');
  const {dailyCopy}=require('./instagram-meme-writer');
  const {createMemeCopy}=require('./instagram-meme-writer');
  const {inspect,render}=require('./daily-reel-video');
  const day=phoenixDate();
  const root=require('./reel-slots').rootFor(env);
  const target=path.join(root,slot ? day+'-slot'+slot : day);
  await fs.mkdir(root,{recursive:true,mode:0o700});
  const exists=async file=>fs.stat(file).then(()=>true,e=>{if(e.code!=='ENOENT')throw e;return false;});
  if(await exists(target)){
    if(!slot || await exists(path.join(target,'delivery.claim')))return {status:'already drafted',target};
    return {status:'prepared',target};
  }
  const cache=path.join(root,day+'.ranked.json');
  let report;
  if(reviewed)report={accounts:[],candidates:[reviewed.c]};
  else if(slot && await exists(cache)){
    const saved=JSON.parse(await fs.readFile(cache));
    report=saved.report;
    pool.push(...saved.pool);
    pools.crossNiche.push(...saved.crossNiche);
  }else{
    report=await scanPool(root,pool,pools,{maxPages:1,accountId,accessToken:token});
    if(slot && report.accounts.every(a=>a.status!=='not_scanned' && ![4,17,32,613,80004].includes(a.code))){
      await fs.writeFile(cache,JSON.stringify({pool,crossNiche:pools.crossNiche,report}),{mode:0o600});
    }
  }
  if (!reviewed && !report.accounts.some(a=>a.pages)) throw Error('No discovery data');
  console.log('Accounts attempted',report.accounts.length,'Candidates',report.candidates.length);
  if (!reviewed && report.accounts.some(a=>[4,17,32,613,80004].includes(a.code))) throw Error('Meta rate limited. Resume next scan');
  const used = new Set(reviewed ? [] : (await query('SELECT source_id FROM instagram_meme_reviews')).rows.map(r=>String(r.source_id)));
  const ledger=path.join(root,'used.jsonl');
  // Also reserve the local launch sample when this job first runs on Render.
  if (!reviewed) used.add('18360962389172724');
  const history=[];
  const angles=new Set(),captions=new Set();
  const normalize=lines=>lines.join(' ').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(await exists(ledger)) for(const line of (await fs.readFile(ledger,'utf8')).split('\n').filter(Boolean)){
    const {sourceId,hash}=JSON.parse(line);
    history.push(JSON.parse(line));
    used.add(sourceId); used.add(hash);
  }
  for(const dir of await fs.readdir(root)){
    if(!/^\d{4}-\d{2}-\d{2}(?:-slot[123])?$/.test(dir))continue;
    const receipt=JSON.parse(await fs.readFile(path.join(root,dir,'caption.json')));
    if(receipt.day===day){
      angles.add(receipt.angle);
      captions.add(normalize(receipt.lines));
    }
    used.add(receipt.sourceId);
    used.add(receipt.hash);
  }
  for(const c of rank(report.candidates,pools.crossNiche,history)){
    const age=Date.now()-Date.parse(c.publishedAt);
    if(!pool.includes(c.sourceAccount)||used.has(c.sourceId)||!c.mediaAvailable||age<0||age>14*86400000) continue;
    const tmp=await fs.mkdtemp(path.join(root,'.working-'));
    try {
      const input=path.join(tmp,'input.mp4');
      if (reviewed) {
        await fs.copyFile(reviewed.file,input);
      } else {
      const media=await findSourceVideo({username:c.sourceAccount,sourceId:c.sourceId,accountId,token,maxPages:1});
      if(media.status!=='available') continue;
      await downloadSourceVideo({url:media.url,destination:input});
      }
      const hash=crypto.createHash('sha256').update(await fs.readFile(input)).digest('hex');
      if(used.has(hash))continue;
      const inspection=await inspect(input,tmp,env.REEL_ROYALTY_FREE_AUDIO);
      if(!inspection){console.log(c.sourceId,'duration or audio');continue;}
      const {framePaths,fallback}=inspection;
      const copy=reviewed ? dailyCopy(reviewed) : await createMemeCopy({daily:true,avoid:[...angles].filter(Boolean),source:c,framePaths,env,canSpend:require('./instagram-meme-batch').makeCanSpend(query)});
      if (!copy) throw Error('Unsafe copy');
      if(!reviewed && copy.status!=='draft'){
        console.log(c.sourceId,copy.reason);
        if(['budget_unavailable','audit_unavailable','copy_failed'].includes(copy.reason)) break;
        continue;
      }
      if(!reviewed && (angles.has(copy.angle)||captions.has(normalize(copy.lines))))continue;
      const draft=path.join(tmp,'draft');
      await fs.mkdir(draft);
      const probe=await render(input,draft,copy,fallback);
      const digest=crypto.createHash('sha256').update(await fs.readFile(path.join(draft,'reel.mp4'))).update(copy.caption).digest('hex').slice(0,16);
      const record={day,digest,angle:copy.angle,sourceId:c.sourceId,hash,cross:pools.crossNiche.includes(c.sourceAccount),account:c.sourceAccount};
      await fs.writeFile(path.join(draft,'caption.json'),JSON.stringify({...record,source:c.permalink,caption:copy.caption,lines:copy.lines,probe,status:'needs review'},null,2));
      if(phoenixDate()!==day) throw Error('Day changed');
      // Directory rename cannot replace another completed, nonempty draft.
      await fs.rename(draft,target);
      await fs.appendFile(ledger,JSON.stringify(record)+'\n',{mode:0o600});
      return {status:'draft',target,probe,source:c.permalink,lines:copy.lines,caption:copy.caption};
    } catch(e) {
      if(reviewed || await exists(target)) throw e;
      console.warn('Candidate held',c.sourceId,e.code||e.name);
    } finally {await fs.rm(tmp,{recursive:true,force:true});}
  }
  throw Error('No verified draft available');
}
// Only called through the existing guild and private channel checks. The
// Instagram Worker requires a Discord CDN attachment and dedupes by source ID.
async function deliver(dir,day,channel,env) {
  if(env.AUTO_POST!=='true' || day!==phoenixDate())return {status:'off'};
  const origin=new URL(env.INSTAGRAM_MEME_WORKER_ORIGIN);
  if(channel.id!==env.SOCIAL_POST_APPROVAL_CHANNEL_ID || origin.protocol!=='https:' ||
    !env.INSTAGRAM_MEME_PUBLISH_SECRET || env.INSTAGRAM_MEME_PUBLISH_ENABLED!=='true')throw Error('Publishing unavailable');
  const meta=JSON.parse(await fs.readFile(path.join(dir,'caption.json')));
  const video=await fs.readFile(path.join(dir,'reel.mp4'));
  const digest=crypto.createHash('sha256').update(video).update(meta.caption).digest('hex').slice(0,16);
  if(meta.day!==day || meta.digest!==digest)throw Error('Reel changed after preparation');
  await fs.writeFile(path.join(dir,'delivery.claim'),digest,{flag:'wx'});
  const msg=await channel.send({content:'Sending Reel to @thbettinghub',allowedMentions:{parse:[]},
    files:[{attachment:video,name:'instagram-meme.mp4'}]});
  const videoUrl=msg.attachments.first()?.url;
  if(!videoUrl)throw Error('Missing video receipt');
  const body=JSON.stringify({sourceId:meta.sourceId,digest,videoUrl,caption:meta.caption,channelId:channel.id});
  for(let i=0;i<20;i++){
    if(env.AUTO_POST!=='true'||day!==phoenixDate())break;
    const response=await fetch(origin.origin+'/internal/instagram/approved-meme',{method:'POST',redirect:'error',
      headers:{Authorization:'Bearer '+env.INSTAGRAM_MEME_PUBLISH_SECRET,'Content-Type':'application/json'},
      body,signal:AbortSignal.timeout(80000)});
    if(!response.ok)throw Error('Check Instagram delivery');
    const receipt=await response.json();
    const confirmedAt=Date.now();
    await fs.writeFile(path.join(dir,'delivery.json'),JSON.stringify({messageId:msg.id,status:receipt.status,mediaId:receipt.mediaId,confirmedAt}));
    if(receipt.status==='published' && /^\d+$/.test(receipt.mediaId||'')){
      const stamp=new Date(confirmedAt).toLocaleString('en-US',{timeZone:'America/Phoenix'});
      await msg.edit({content:'✅ Reel posted to @thbettinghub • '+stamp+' MST\nInstagram media ID '+receipt.mediaId,allowedMentions:{parse:[]}});
    } else if(receipt.status!=='processing'){
      await msg.edit({content:'Reel held • Instagram publication unconfirmed',allowedMentions:{parse:[]}});
    }
    if(receipt.status!=='processing')return {status:receipt.status};
    await new Promise(resolve=>setTimeout(resolve,15000));
  }
  return {status:'check delivery'};
}
module.exports={daily,deliver};
if(require.main===module){
  if(process.argv[2]!=='--dry-run') throw Error('Use --dry-run');
  daily(process.env,process.argv[3] ? JSON.parse(require('node:fs').readFileSync(process.argv[3])) : null).then(console.log).catch(e=>{console.error(e.message);process.exitCode=1;})
    .finally(()=>require('./audit-store').closeAuditStore());
}
