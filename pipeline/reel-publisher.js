'use strict';
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const exec=require('node:util').promisify(require('node:child_process').execFile);
const {rootFor,gapClear}=require('./reel-slots');
const {phoenixDate}=require('./instagram-meme-nightly');
const providers=require('./reel-providers');

async function save(file,row){
  const tmp=file+'.'+crypto.randomUUID();
  await fs.writeFile(tmp,JSON.stringify(row),{mode:0o600});
  await fs.rename(tmp,file);
}
async function sendOne(root,platform,auth,context){
  const {meta,env,channel}=context;
  const reelId=String(meta.sourceId);
  const key=path.join(root,reelId+'.'+platform);
  const file=key+'.json';
  const row={reelId,platform,digest:meta.digest,status:'checking',postId:null,publicUrl:null};
  // Exclusive creation across processes. Never release a claim after an upload
  // may have reached a provider, even when writing the final receipt fails.
  try{await fs.writeFile(key+'.claim',meta.digest,{flag:'wx'});}
  catch(e){
    if(e.code!=='EEXIST')throw e;
    return JSON.parse(await fs.readFile(file).catch(()=>'null'))||{...row,status:'held'};
  }
  let upload;
  try{
    if(platform==='instagram' && (!channel || channel.id!==env.SOCIAL_POST_APPROVAL_CHANNEL_ID))throw Error();
    upload=await auth(env);
    if(platform==='tiktok' && env.TIKTOK_APPROVED_DIGEST!==meta.digest)throw Object.assign(Error(),{reason:'creator consent required'});
    if(env.AUTO_POST!=='true'||meta.day!==phoenixDate())throw Error();
  }catch(e){
    row.status=e.reason||'preflight failed';
    await save(file,row);
    await fs.unlink(key+'.claim');
    return row;
  }
  row.status='sending';
  await save(file,row);
  try{Object.assign(row,await upload(context));}
  catch{row.status='unconfirmed';}
  row.confirmedAt=Date.now();
  await save(file,row);
  return row;
}
async function fanout(root,context,adapters=providers){
  await fs.mkdir(root,{recursive:true,mode:0o700});
  return Promise.all(Object.entries(adapters).map(([name,auth])=>
    sendOne(root,name,auth,context).catch(()=>({platform:name,status:'ledger error'}))));
}
async function deliver(dir,day,channel,env=process.env){
  if(env.AUTO_POST!=='true'||day!==phoenixDate())return {status:'off'};
  // Serialise the CLI and cron gap check, for the Phoenix day.
  const gate=path.join(rootFor(env),day+'.publishing.claim');
  try{await fs.writeFile(gate,String(Date.now()),{flag:'wx'});}
  catch(e){if(e.code==='EEXIST')return {status:'publication in progress or interrupted'};throw e;}
  try{return await publish(dir,day,channel,env);}
  finally{await fs.unlink(gate);}
}
async function publish(dir,day,channel,env){
  if(env.AUTO_POST!=='true'||day!==phoenixDate())return {status:'off'};
  const root=rootFor(env);
  if(path.dirname(path.resolve(dir))!==root)throw Error('Invalid draft directory');
  const meta=JSON.parse(await fs.readFile(path.join(dir,'caption.json')));
  const video=await fs.readFile(path.join(dir,'reel.mp4'));
  const digest=crypto.createHash('sha256').update(video).update(meta.caption).digest('hex').slice(0,16);
  if(meta.day!==day||meta.digest!==digest||!/^\d{5,32}$/.test(meta.sourceId)||
    !/\bbio link\b/i.test(meta.caption)||!/\nfree picks in the bio link(?:\n21\+ \| not a guarantee)?$/.test(meta.caption)||
    /[\p{Dash}\p{Sc}]|\b(?:profit\w*|lock\w*|dollars?|sportsbook\w*|draft\s?kings|fan\s?duel|bet\s?mgm|bet365|caesars|fanatics|espn\s?bet|pointsbet|betonline|bovada|prizepicks|underdog|hard rock|bet rivers|novig)\b/iu.test([meta.caption,...meta.lines].join(' ')))
    throw Error('Invalid draft');
  const probe=JSON.parse((await exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',path.join(dir,'reel.mp4')])).stdout);
  const v=probe.streams.find(s=>s.codec_type==='video');
  if(v?.codec_name!=='h264'||v.avg_frame_rate!=='30/1'||v.width!==1080||v.height!==1920||!probe.streams.some(s=>s.codec_name==='aac')||
    !(probe.format.duration>=6 && probe.format.duration<=15))throw Error('Invalid Reel format');
  const ledger=path.join(root,'platforms');
  const claim=path.join(dir,'delivery.claim');
  const previous=await fs.readFile(claim,'utf8').catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(!await gapClear(root,Date.now(),dir))return {status:'gap held'};
  if(previous){
    if(previous!=='multi:'+digest)throw Error('Legacy or changed delivery held');
  }else{
    await fs.writeFile(claim,'multi:'+digest,{flag:'wx'});
  }
  const results=await fanout(ledger,{env,channel,meta,video});
  const status=results.some(r=>r.status==='published')?'published':'held';
  const confirmedAt=Math.max(...results.map(r=>r.confirmedAt||0))||Date.now();
  await save(path.join(dir,'delivery.json'),{status,confirmedAt,results});
  if(channel && channel.id===env.SOCIAL_POST_APPROVAL_CHANNEL_ID)
    await channel.send({content:results.map(r=>r.platform+' • '+r.status+' '+(r.publicUrl||r.postId||'')).join('\n'),allowedMentions:{parse:[]}}).catch(()=>{});
  return {status,results};
}
module.exports={deliver,fanout};

// One foreground test uses the same private attachment path and slot ledger.
// No gateway session, channel creation or bot configuration changes.
async function privateChannel(e){
  const {Client,PermissionFlagsBits}=require('discord.js');
  const client=new Client({intents:[]});
  client.rest.setToken(e.DISCORD_TOKEN);
  const guild=await client.guilds.fetch(e.DISCORD_GUILD_ID);
  await guild.roles.fetch();
  const channel=await guild.channels.fetch(e.SOCIAL_POST_APPROVAL_CHANNEL_ID);
  const vip=guild.roles.cache.get(require('../data/recap-workflow.json').website_vip_role_id);
  if(!vip || !channel?.isTextBased() || channel.id===e.PICK_APPROVAL_CHANNEL_ID ||
    [vip,guild.roles.everyone].some(role=>channel.permissionsFor(role)?.has(PermissionFlagsBits.ViewChannel)!==false))
    throw Error('Private receipt channel unavailable');
  return channel;
}
async function one(e){
  if(e.AUTO_POST!=='true'||process.argv[2]!=='--live'||!/^[123]$/.test(process.argv[3]))throw Error('Explicit live slot required');
  const index=Number(process.argv[3]);
  const day=phoenixDate();
  const root=rootFor(e);
  const times=await require('./reel-slots').slots(root,day,e.POSTS_PER_DAY);
  if(index>times.length)throw Error('Disabled slot');
  const prior=await require('./audit-store').query("SELECT 1 FROM instagram_meme_publications WHERE updated_at > NOW() - interval '3 hours' AND status IN ('published','creating','container_created','publishing') LIMIT 1");
  if(!prior?.rows||prior.rows.length)throw Error('Recent Instagram delivery');
  const channel=await privateChannel(e).catch(()=>null);
  const dir=path.join(root,day+'-slot'+index);
  const result=await deliver(dir,day,channel,e);
  console.log(JSON.stringify(result));
  if(result.status!=='published')process.exitCode=1;
}
if(require.main===module)one(process.env)
  .catch(()=>{console.error('Test held. Check today’s prepared slot, configuration and receipts.');process.exitCode=1;})
  .finally(()=>require('./audit-store').closeAuditStore());
