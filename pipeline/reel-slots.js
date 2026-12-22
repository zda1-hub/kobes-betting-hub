'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomInt}=require('node:crypto');
const GAP=180*60000;
const rootFor=env=>path.resolve(env.REEL_DRAFT_ROOT || (env.RENDER ? '/var/data/draft-review' : 'outputs/draft-review'));
async function slots(root,day,count='3'){
  if(!/^[1-3]$/.test(count))throw Error('POSTS_PER_DAY must be 1, 2 or 3');
  await fs.mkdir(root,{recursive:true,mode:0o700});
  const file=path.join(root,day+'.slots.json');
  const midnight=Date.parse(day+'T00:00:00-07:00');
  const times=[540,810,1050].map(m=>midnight+(m+randomInt(5,19))*60000);
  try{await fs.writeFile(file,JSON.stringify(times),{flag:'wx'});}
  catch(e){if(e.code!=='EEXIST')throw e;}
  return JSON.parse(await fs.readFile(file)).slice(0,Number(count));
}
async function gapClear(root,now,except){
  for(const name of await fs.readdir(root)){
    if(!/^\d{4}-\d{2}-\d{2}(?:-slot[123])?$/.test(name))continue;
    const dir=path.join(root,name);
    if(dir===except)continue;
    let claim;
    try{claim=await fs.stat(path.join(dir,'delivery.claim'));}
    catch(e){if(e.code==='ENOENT')continue;throw e;}
    let end=claim.mtimeMs+10*60000;
    try{
      const receipt=JSON.parse(await fs.readFile(path.join(dir,'delivery.json')));
      if(receipt.status==='published')end=receipt.confirmedAt;
    } catch(e){if(e.code!=='ENOENT')throw e;}
    if(!Number.isFinite(end)||now-end<GAP)return false;
  }
  return true;
}
module.exports={rootFor,slots,gapClear};
