'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {scanAccounts,discoverAccount}=require('./instagram-reel-discovery');

function rank(candidates,cross,history) {
  const recent=history.slice(-9);
  const needCross=recent.filter(r=>r.cross).length < Math.ceil(.7*(recent.length+1));
  const score=c=>Math.sqrt(c.views*c.likes)/c.followers;
  return candidates.filter(c=>!needCross || cross.includes(c.sourceAccount))
    .sort((a,b)=>score(b)-score(a));
}

async function scanPool(root,selected,pools,options) {
  const file=path.join(root,'discovered.json');
  let extra={crossNiche:[],betting:[],checked:0};
  try { extra=JSON.parse(await fs.readFile(file)); }
  catch(e){if(e.code!=='ENOENT')throw e;}
  for(const group of ['crossNiche','betting']) {
    pools[group].push(...extra[group]);
    selected.push(...extra[group]);
  }
  const order=[...new Set([...(extra.pending || []).filter(name=>selected.includes(name)),...selected])];
  const weekly=Date.now()-extra.checked>=7*86400000;
  const report=await scanAccounts({...options,text:order.join('\n'),discover:weekly});
  extra.pending=report.accounts.filter(a=>a.status==='not_scanned'||[4,17,32,613,80004].includes(a.code)).map(a=>a.username);
  const save=async()=>{
    const tmp=file+'.'+process.pid+'.tmp';
    await fs.writeFile(tmp,JSON.stringify(extra,null,2));
    await fs.rename(tmp,file);
  };
  await save();
  if(!weekly || extra.pending.length || !report.accounts.some(a=>a.pages))return report;
  // Use public credits as leads. Require a matching bio and two recent viral videos.
  const leads=new Map();
  for(const account of report.accounts) for(const handle of account.mentions||[]) {
    if(!selected.includes(handle)) leads.set(handle,(leads.get(handle)||0)+1);
  }
  for(const [username] of [...leads].sort((a,b)=>b[1]-a[1]).slice(0,16)){
    const found=await discoverAccount({...options,discover:true,username});
    if([4,17,32,190,613,80004].includes(found.code))break;
    const bio=found.biography||'';
    const viral=found.candidates.filter(c=>c.mediaAvailable && Date.now()-Date.parse(c.publishedAt)<14*86400000 &&
       (c.likes+c.comments)/c.followers>=.01);
    if(viral.length<2 || !/meme|comedy|funny|humor|reaction|parody|satire/i.test(bio))continue;
    const group=/bett?ing|wager|parlay|gambling|sports picks/i.test(bio)?'betting':'crossNiche';
    extra[group].push(username);
    pools[group].push(username);
    selected.push(username);
    report.candidates.push(...viral);
  }
  extra.checked=Date.now();
  await save();
  return report;
}
module.exports={rank,scanPool};
