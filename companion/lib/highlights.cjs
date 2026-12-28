const {createHash}=require('node:crypto')
const {REST,PermissionFlagsBits:P}=require('discord.js')
const rooms={all:'1587253797799993455',writeup:'1587253799712591904',expert:'1587253803089002497',streak:'1587253804871590068',trend:'1587253804871590068'}
const valid=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)
function highlights({db,env,guild,io,now=Date.now,api}){
 const get=(q,...p)=>db.prepare(q).get(...p),all=(q,...p)=>db.prepare(q).all(...p),run=(q,...p)=>db.prepare(q).run(...p)
 const log=(actor,id,event)=>run('INSERT INTO highlight_events VALUES(?,?,?,?)',now(),actor,id,event)
 const rest=api||(env.WINNER_PRIVATE_DELIVERY==='true'&&env.BOARD_TOKEN&&new REST({retries:0}).setToken(env.BOARD_TOKEN))
 const score=()=>get('SELECT * FROM scoreboard WHERE id=1')
 const active=()=>all('SELECT details,override FROM highlights WHERE enabled=1 AND expires>? ORDER BY published DESC,id',now()).map(r=>({...JSON.parse(r.details),override:r.override}))
 const top=items=>items.filter(x=>x.override!==-1).sort((a,b)=>b.override-a.override||b.score-a.score||b.publishedAt-a.publishedAt).slice(0,3)
 function ingest(body){
  db.exec('BEGIN IMMEDIATE')
  try{
   const {stats,activeIds,card}=body
   let result={ok:true}
   if(body.type==='stats'&&Number.isSafeInteger(stats.asOf)&&Array.isArray(stats.sources)&&Array.isArray(activeIds)&&activeIds.every(valid)){
    const prior=score()
    if(prior&&JSON.parse(prior.stats).asOf>stats.asOf)throw Error('Stale snapshot')
    run('INSERT OR REPLACE INTO scoreboard VALUES(1,?,?)',JSON.stringify(stats),JSON.stringify(activeIds))
    const ids=new Set(activeIds)
    for(const x of all('SELECT id,enabled FROM highlights WHERE expires>?',now())){
     if(x.enabled!==+ids.has(x.id)){
      run('UPDATE highlights SET enabled=? WHERE id=?',+ids.has(x.id),x.id)
      log('ledger',x.id,'eligibility changed')
     }
    }
    result.regenerate=activeIds.filter(id=>{const r=get('SELECT regenerate FROM highlights WHERE id=?',id);return !r||r.regenerate})
   }else if(body.type==='card'&&valid(card.id)&&Object.hasOwn(rooms,card.kind)&&card.kind!=='all'&&Number.isFinite(card.score)&&
    Number.isSafeInteger(card.publishedAt)&&card.publishedAt<=now()+30000&&card.expiresAt===card.publishedAt+129600000&&card.expiresAt>now()&&
    JSON.parse(score()?.available||'[]').includes(card.id)&&[card.title,card.selection,card.result,card.source].every(t=>typeof t==='string'&&t.trim())){
    const {image,...data}=card
    const png=Buffer.from(image,'base64')
    if(png.length<32||png.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Invalid graphic')
    const old=get('SELECT published,expires,details,png FROM highlights WHERE id=?',card.id)
    if(old&&JSON.parse(old.details).kind!==card.kind)throw Error('Category changed')
    if(old){data.publishedAt=old.published;data.expiresAt=old.expires}
    if(data.expiresAt<=now())throw Error('Expired')
    run('INSERT INTO highlights(id,published,expires,details,png) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET details=excluded.details,png=excluded.png,regenerate=0',data.id,data.publishedAt,data.expiresAt,JSON.stringify(data),png)
    for(const room of [rooms.all,rooms[data.kind]])run('INSERT OR IGNORE INTO deliveries(card,channel) VALUES(?,?)',data.id,room)
    if(old&&(old.details!==JSON.stringify(data)||!png.equals(old.png)))run("UPDATE deliveries SET status='edit',retry=0 WHERE card=? AND status='sent'",data.id)
    log('ledger',data.id,old?'refresh':'import')
   }else throw Error('Invalid feed')
   db.exec('COMMIT');io.emit('highlights');return result
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 function list(admin){
  const items=active(),stats=JSON.parse(score()?.stats||'{"sources":[]}')
  const feed=[...items.filter(c=>['expert','writeup'].includes(c.kind)),...items.filter(c=>c.kind==='streak'),...items.filter(c=>c.kind==='trend')].slice(0,25)
  const data={feed,featured:top(items),stats,serverTime:now(),trends:items.filter(x=>x.kind==='trend'),streaks:items.filter(x=>x.kind==='streak')}
  if(admin)Object.assign(data,{items,archive:all('SELECT details FROM highlights WHERE expires<=? OR enabled=0 ORDER BY published DESC LIMIT 100',now()).map(x=>JSON.parse(x.details)),
   discord:{configured:!!rest,...get("SELECT max(last_sent) lastSent,count(error) failed,count(CASE WHEN (message IS NOT NULL OR status IN ('sending','deleting')) AND (expires<=? OR enabled=0) THEN 1 END) pendingDeletion FROM deliveries JOIN highlights ON highlights.id=deliveries.card",now())},
   events:all('SELECT * FROM highlight_events ORDER BY rowid DESC LIMIT 20')})
  return data
 }
 function act({id,op},actor){
  if(!valid(id)||!get('SELECT 1 FROM highlights WHERE id=?',id))throw Error()
  if(['feature','remove','auto'].includes(op))run('UPDATE highlights SET override=? WHERE id=?',op==='feature'?1:op==='remove'?-1:0,id)
  else if(op==='regenerate')run('UPDATE highlights SET regenerate=1 WHERE id=?',id)
  else if(op==='retry')run('UPDATE deliveries SET retry=0 WHERE card=?',id)
  else throw Error()
  log(actor,id,op);io.emit('highlights')
 }
 function image(id,admin){
  if(!valid(id))return null
  return get('SELECT png FROM highlights WHERE id=? AND (?=1 OR (enabled=1 AND expires>?))',id,+admin,now())?.png
 }
 // A timed-out POST may have reached Discord. Walk back to the original
 // publication before retrying or expiring it, including across a restart.
 async function reconcile(base,d){
  let before
  while(true){
   const query=new URLSearchParams({limit:'100'})
   if(before)query.set('before',before)
   const history=await rest.get(base,{query})
   const match=history.find(m=>m.author.id===env.BOARD_BOT_ID&&m.content?.endsWith('kbh:'+d.card))
   if(match)return match.id
   if(history.length<100||Date.parse(history.at(-1).timestamp)<d.published-60000)return null
   const cursor=history.at(-1).id
   if(!cursor||cursor===before)throw Error('Delivery uncertain')
   before=cursor
  }
 }
 function current(id){
  return get('SELECT details FROM highlights WHERE id=? AND enabled=1 AND expires>?',id,now())
 }
 async function remove(base,message,params){
  run("UPDATE deliveries SET status='deleting',message=? WHERE card=? AND channel=?",message,...params)
  if(message)try{await rest.delete(base+'/'+message)}catch(e){if(e.code!==10008)throw e}
  run("UPDATE deliveries SET status='deleted',message=NULL,error=NULL,pinned=0,attempts=0,retry=0 WHERE card=? AND channel=?",...params)
  log('bot',params[0],'removed '+params[1])
 }
 let busy=false
 async function tick(){
  if(!rest||busy)return
  busy=true
  try{
   const first=top(active())[0]?.id
   // Expiry preempts backoff for a failed publish or pin. Failed deletions
   // themselves use the persisted retry time.
   for(const d of all(`SELECT d.*,h.published FROM deliveries d JOIN highlights h ON h.id=d.card
    WHERE ((expires<=? OR enabled=0) AND (message IS NOT NULL OR status IN ('sending','deleting'))
      AND (status!='deleting' OR retry<=?))
    OR (retry<=? AND expires>? AND enabled=1 AND (status!='sent' OR pinned!=(channel=? AND card=?)))
    ORDER BY expires ASC`,now(),now(),now(),now(),rooms.all,first||'')){
    const root='/channels/'+d.channel,base=root+'/messages',params=[d.card,d.channel]
    try{
     let message=d.message
     if(!message&&['sending','deleting'].includes(d.status)){
      if(!current(d.card))run("UPDATE deliveries SET status='deleting' WHERE card=? AND channel=?",...params)
      message=await reconcile(base,d)
     }
     if(!current(d.card)){
      await remove(base,message,params)
      continue
     }
     const ch=await rest.get(root)
     if(ch.guild_id!==guild||ch.parent_id!=='1587240452107800657'||!ch.permission_overwrites.some(o=>o.id===guild&&(BigInt(o.deny)&P.ViewChannel))||
       ch.permission_overwrites.some(o=>BigInt(o.allow)&P.ViewChannel&&!(o.type===1&&o.id===env.BOARD_BOT_ID)))throw Error('Private channel check failed')
     // Corrections and revocations can arrive during every await.
     const fresh=current(d.card)
     if(!fresh){await remove(base,message,params);continue}
     if(d.status!=='sent'){
      const c=JSON.parse(fresh.details)
      const body={content:'**'+c.title+' • '+c.source+'**\n'+c.selection+' • '+c.result+'\n'+c.period+' • expires <t:'+Math.floor(c.expiresAt/1000)+':R>\n-# kbh:'+c.id,allowed_mentions:{parse:[]},attachments:[]}
      const files=[{name:'kbh.png',data:Buffer.from(image(d.card,true))}]
      const original=files[0].data
      if(!message){
       const nonce=createHash('sha256').update(c.id+':'+d.channel).digest('hex').slice(0,24)
       run("UPDATE deliveries SET status='sending' WHERE card=? AND channel=?",...params)
       message=(await rest.post(base,{body:{...body,nonce,enforce_nonce:true},files})).id
      }else await rest.patch(base+'/'+message,{body,files})
      const latest=current(d.card)
      if(!latest){await remove(base,message,params);continue}
      const dirty=latest.details!==fresh.details||!original.equals(image(d.card,true))
      run("UPDATE deliveries SET message=?,status=?,last_sent=?,attempts=0,error=NULL,retry=0 WHERE card=? AND channel=?",message,dirty?'edit':'sent',now(),...params)
      log('bot',d.card,'sent '+d.channel)
      if(dirty)continue
     }
     const pin=d.channel===rooms.all&&top(active())[0]?.id===d.card
     if(+pin!==d.pinned){
      await rest[pin?'put':'delete'](root+'/pins/'+message)
      run('UPDATE deliveries SET pinned=?,error=NULL,attempts=0,retry=0 WHERE card=? AND channel=?',+pin,...params)
      if(!current(d.card))await remove(base,message,params)
     }
    }catch(e){
     const reason=String(e.code||e.status||'delivery unavailable')
     run('UPDATE deliveries SET error=?,retry=?,attempts=attempts+1 WHERE card=? AND channel=?',reason,now()+Math.min(300000,2000*2**d.attempts),...params)
     log('bot',d.card,'failed '+d.channel+' '+reason)
    }
   }
  }finally{busy=false}
 }
 const timer=setInterval(()=>tick().catch(()=>console.warn('Winner sync delayed')),1000)
 timer.unref()
 return {ingest,list,act,image,tick,stop:()=>clearInterval(timer)}
}
module.exports={highlights,rooms}
