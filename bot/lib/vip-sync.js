'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {hash,build,ttl}=require('./vip-winners');
const {render}=require('./vip-art');
function transport(env){
 const url=new URL(env.VIP_FEED_URL);
 if(url.protocol!=='https:'||url.username||url.password||!env.VIP_FEED_TOKEN)throw Error('Secure VIP feed endpoint and token required');
 return async data=>{
  const res=await fetch(url,{method:'POST',headers:{authorization:'Bearer '+env.VIP_FEED_TOKEN,'content-type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(15000),redirect:'error'});
  if(!res.ok)throw Error('Feed rejected '+res.status);
  return res.status===204?{}:res.json();
 };
}
async function sync({rows,cfg,directory,env=process.env,post=transport(env),draw=render,clock=Date.now}){
 await fs.mkdir(directory,{recursive:true,mode:0o700});
 const file=path.join(directory,'vip-feed-receipts.json');
 let state={records:{},deliveryFailures:0,generationFailures:0};
 try{state=JSON.parse(await fs.readFile(file,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
 async function save(){
  await fs.writeFile(file+'.tmp',JSON.stringify(state),{mode:0o600});
  await fs.rename(file+'.tmp',file);
 }
 const now=clock(),{stats,cards}=build(rows,cfg,now,state.records);
 const fresh=cards.filter(c=>!state.records[c.id]||state.records[c.id].publishedAt+ttl>now);
 const activeIds=fresh.map(c=>c.id);
 const statsResponse=await post({type:'stats',stats:{...stats,deliveryFailures:state.deliveryFailures,generationFailures:state.generationFailures},activeIds});
 const regen=new Set(statsResponse?.regenerate||[]);
 state.generationFailures=0;state.deliveryFailures=0;
 for(const raw of fresh.sort((a,b)=>b.score-a.score)){
  const {id,...fields}=raw;
  const signature=hash({...fields,publishedAt:0,expiresAt:0});
  const record=state.records[id];
  if(record?.signature===signature&&!regen.has(id))continue;
  let image;
  try{image=await draw(raw,env.VIP_MEDIA_DIR)}
  catch{state.generationFailures++;console.warn('VIP graphic held for retry',id);continue}
  const publishedAt=record?.publishedAt||clock(),expiresAt=publishedAt+ttl;
  if(expiresAt<=clock())continue;
  // Persist the first attempt before network I/O. Timeouts retry the identical ID and expiry.
  if(!record){state.records[id]={publishedAt};await save()}
  try{
   await post({type:'card',card:{...fields,id,publishedAt,expiresAt,image}});
   state.records[id].signature=signature;
   await save();
  }catch{state.deliveryFailures++;console.warn('VIP delivery held for retry',id)}
 }
 await save();
 return state;
}
module.exports={sync,transport};
