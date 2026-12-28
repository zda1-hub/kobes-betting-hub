'use strict';
const {REST,PermissionFlagsBits:P}=require('discord.js');
const {createHash}=require('node:crypto');

const channel='1570287328918896680';
const botRole='1539104364445048844';
const official=['espn.com','nba.com','wnba.com','nfl.com','nhl.com','mlb.com','ncaa.com','ncaa.org','espncricinfo.com','mlssoccer.com','ufc.com','pgatour.com','atptour.com','wtatennis.com','fifa.com','uefa.com','premierleague.com'];
function checkEvidence(text){
  if(typeof text!=='string'||text.length>500||/[<>\s]/.test(text))throw Error('Official result URL required.');
  const url=new URL(text);
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.href.length>500||url.pathname==='/'||
    !official.some(domain=>url.hostname===domain||url.hostname.endsWith('.'+domain)))throw Error('Use an ESPN or official league result URL.');
  return url.href;
}
function isPrivate(c,guild,bot){
  if(c?.id!==channel||c.guild_id!==guild||c.name!=='social-post-approvals'||c.type!==0)return false;
  const acl=c.permission_overwrites;
  return Array.isArray(acl)&&acl.some(p=>p.id===guild&&p.type===0&&(BigInt(p.deny)&P.ViewChannel))&&
    acl.every(p=>!(BigInt(p.allow)&P.ViewChannel)||(p.type===0&&p.id===botRole)||(p.type===1&&p.id===bot));
}
function corrections({db,env,guild,api,now=Date.now}){
  const rest=api||(env.WINNER_PRIVATE_DELIVERY==='true'&&env.BOARD_TOKEN&&env.BOARD_BOT_ID&&new REST({retries:0}).setToken(env.BOARD_TOKEN));
  db.exec(`CREATE TABLE IF NOT EXISTS grade_review_requests(
    request_id TEXT PRIMARY KEY, card TEXT NOT NULL REFERENCES highlights(id), actor TEXT NOT NULL,
    reason TEXT NOT NULL, evidence TEXT NOT NULL, created INTEGER NOT NULL,
    state TEXT NOT NULL, message_id TEXT, detail TEXT
  )`);
  db.prepare("UPDATE grade_review_requests SET state='held' WHERE state='checking'").run();
  const requireAdmin=user=>{
    if(user?.admin!==true||user.vip!==true||!/^\d{17,20}$/.test(user.id))throw Error('Reviewer access required.');
  };
  const row=key=>db.prepare('SELECT request_id AS requestId,state AS status,message_id AS messageId,detail FROM grade_review_requests WHERE request_id=?').get(key);
  function list(user){
    requireAdmin(user);
    return db.prepare('SELECT request_id AS requestId,card AS id,actor,reason,evidence,created,state AS status,message_id AS messageId,detail FROM grade_review_requests ORDER BY created DESC LIMIT 100').all();
  }
  async function request(user,{id,reason,evidence}){
    requireAdmin(user);
    if(typeof id!=='string'||!/^[0-9a-f]{64}$/.test(id)||typeof reason!=='string'||reason.trim().length<5||reason.length>300)
      throw Error('Select a winner and provide 5 to 300 characters of context.');
    reason=reason.trim().replace(/\s+/g,' ');
    evidence=checkEvidence(evidence);
    const details=db.prepare('SELECT details FROM highlights WHERE id=?').get(id)?.details;
    if(!details)throw Error('Unknown highlight.');
    const card=JSON.parse(details);
    if(typeof card.pickId!=='string'||!card.pickId||card.pickId.length>80)throw Error('Official pick ID unavailable.');
    const key=createHash('sha256').update(JSON.stringify([id,reason,evidence])).digest('hex');
    const set=(state,detail,message=null)=>{
      db.prepare('UPDATE grade_review_requests SET state=?,detail=?,message_id=? WHERE request_id=?').run(state,detail,message,key);
      return row(key);
    };
    db.prepare("INSERT OR IGNORE INTO grade_review_requests VALUES(?,?,?,?,?,?,'queued',NULL,NULL)").run(key,id,user.id,reason,evidence,now());
    if(!db.prepare("UPDATE grade_review_requests SET state='checking' WHERE request_id=? AND state IN ('queued','held')").run(key).changes)return row(key);
    if(!rest)return set('held','Private delivery is disabled. Resubmit once configured.');
    const root='/channels/'+channel;
    try{
      if(!isPrivate(await rest.get(root),guild,env.BOARD_BOT_ID))return set('held','Private approvals permissions need review.');
    }catch{return set('held','Could not verify the private approval room.');}
    // The slash command stays human only. Never send an OVERRIDE or apply a grade from a URL.
    const safe=(x,n=180)=>String(x).replace(/[\n\r<>*`@]/g,' ').slice(0,n);
    const content=[
      '**Grade review requested • no result changed**',
      'Official pick ID • '+safe(card.pickId),
      safe(card.source)+' • '+safe(card.selection),
      'On file • '+safe(card.result),
      'Review note • '+safe(reason,300),
      'Evidence to verify • <'+evidence+'>',
      'Check the original terms and final box score. If a correction is needed, use /grade-pick on the official pick ID.',
      'Reviewer '+user.id+' • review:'+key
    ].join('\n');
    set('unverified','Check private approvals before retrying.');
    try{
      const receipt=await rest.post(root+'/messages',{body:{content,allowed_mentions:{parse:[]},flags:4,nonce:key.slice(0,24),enforce_nonce:true}});
      if(receipt?.channel_id!==channel||receipt.author?.id!==env.BOARD_BOT_ID||!receipt.id)return row(key);
      return set('sent','Awaiting human review.',receipt.id);
    }catch(error){
      if([400,401,403,404,429].includes(error.status))return set('held','Discord rejected delivery. Check permissions or retry later.');
      return row(key);
    }
  }
  return {list,request};
}
module.exports={corrections};
