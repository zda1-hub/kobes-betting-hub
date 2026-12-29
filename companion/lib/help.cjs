const {randomUUID}=require('node:crypto')
const push=require('web-push')
const {answer,insight}=require('./assistant.cjs')
function help({db,io,env,sync,guild,client,rules,notify=(...args)=>push.sendNotification(...args),now=Date.now}){
 const owner=/^\d{17,20}$/.test(env.KBH_OWNER_ID||'')?env.KBH_OWNER_ID:null
 const get=(q,...p)=>db.prepare(q).get(...p)
 const all=(q,...p)=>db.prepare(q).all(...p)
 const run=(q,...p)=>db.prepare(q).run(...p)
 const setting=k=>get('SELECT value FROM help_settings WHERE name=?',k)?.value
 const thread=id=>get('SELECT * FROM support_threads WHERE id=?',id)
 const emit=(uid,event,id)=>io.to('user:'+uid).emit(event,id)
 const changed=t=>{emit(t.member,'support',t.id);emit(owner,'support',t.id)}
 function atomic(fn){
  db.exec('BEGIN IMMEDIATE')
  try{fn();db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}
 }
 async function alert(t){
  emit(owner,'question',t.id)
  const rows=sync.pushReady?all('SELECT * FROM push_subscriptions WHERE user_id=?',owner):[]
  const results=await Promise.allSettled(rows.map(async r=>{
   try{await notify(JSON.parse(r.subscription),JSON.stringify({
    title:'KBH • member support',body:'Open now to reply before the AI helper.',url:'/?support='+t.id,tag:t.id
   }),{urgency:'high',TTL:15,timeout:6000})}
   catch(e){if([404,410].includes(e.statusCode))run('DELETE FROM push_subscriptions WHERE endpoint=?',r.endpoint);throw e}
  }))
  const status=results.some(x=>x.status==='fulfilled')?'accepted':rows.length?'failed':'not enabled'
  run('UPDATE support_threads SET push_state=? WHERE id=?',status,t.id)
  emit(owner,'support',t.id)
 }
 const add=(id,author,text)=>run('INSERT INTO support_messages(thread,author,body,sent) VALUES(?,?,?,?)',id,author,text,now())
 const reply=(id,text)=>add(id,'ai',answer(text,guild,rules,setting('trial')||'https://kobesbettinghub.com/'))
 function tick(){
  for(const t of all("SELECT * FROM support_threads WHERE state='waiting' AND deadline<=?",now())){
   atomic(()=>{
    if(!run("UPDATE support_threads SET state='ai',answered=?,updated=? WHERE id=? AND state='waiting'",now(),now(),t.id).changes)return
    const msgs=all("SELECT body FROM support_messages WHERE thread=? AND author='member' AND id>coalesce((SELECT max(id) FROM support_messages WHERE thread=? AND author='ai'),0) ORDER BY id",t.id,t.id)
    reply(t.id,msgs.map(m=>m.body).join(' '))
   })
   changed(t)
  }
 }
 const timer=setInterval(()=>{try{tick()}catch{console.warn('Support retry pending')}},100)
 timer.unref()
 const clean=s=>typeof s==='string'&&s.trim().length<=1500?s.trim():''
 function support(user,data,send){
  if(!owner)return send(503,{error:'Support is awaiting owner setup.'})
  const admin=user.id===owner
  const uid=user.id
  const id=data.id||''
  const t=typeof id==='string'&&id?thread(id):null
  if(id&&(!t||(!admin&&t.member!==uid)))return send(404,{error:'Conversation unavailable.'})
  const text=clean(data.text)
  if(data.op==='ask'&&!admin&&text&&(!id||t.state!=='closed')){
   if(get('SELECT count(*) n FROM support_messages m JOIN support_threads t ON t.id=m.thread WHERE t.member=? AND m.author=? AND m.sent>?',uid,'member',now()-60000).n>=6)return send(429,{error:'Give it a minute before sending more.'})
   const key=id||randomUUID(),at=now()
   atomic(()=>{
    if(!t)run("INSERT INTO support_threads(id,member,name,state,created,deadline,updated) VALUES(?,?,?,'waiting',?,?,?)",key,uid,user.name,at,at+15000,at)
    add(key,'member',text)
    if(t?.state==='ai')run("UPDATE support_threads SET state='waiting',deadline=?,answered=NULL,push_state='pending' WHERE id=?",at+15000,key)
    run('UPDATE support_threads SET updated=? WHERE id=?',at,key)
   })
   const current=thread(key)
   alert(current).catch(()=>console.warn('Owner alert failed'))
   changed(current)
   return send(200,{id:key})
  }
  if(admin&&t&&['claim','reply','close'].includes(data.op)&&t.state!=='closed'&&(data.op!=='reply'||text)){
   atomic(()=>{
    run('UPDATE support_threads SET state=?,claimed=coalesce(claimed,?),updated=? WHERE id=?',data.op==='close'?'closed':'human',now(),now(),id)
    if(data.op==='reply')add(id,'human',text)
   })
   changed(t);return send(200,{id})
  }
  if(data.op)return send(400,{error:'Action unavailable. Refresh the chat.'})
  const fields='id,name,state,deadline,updated'+(admin?',push_state':'')
  const list=all('SELECT '+fields+' FROM support_threads '+(admin?'':'WHERE member=? ')+'ORDER BY updated DESC LIMIT 100',...admin?[]:[uid])
  return send(200,{list,serverTime:now(),messages:t?all('SELECT author,body,sent FROM support_messages WHERE thread=? ORDER BY id',id):[]})
 }
 function parse(text){
  text=text.replace(/^(?:please )?(?:post|draft|send) (?:an? )?announcement[ :]+/i,'announce: ')
   .replace(/^(?:please )?(?:turn|switch) (?:the )?free (?:trend )?preview (on|off)[.!]?$/i,'preview: $1')
   .replace(/^set (?:the )?([a-z_]+) (?:description|topic) to /i,'topic $1: ')
   .replace(/^set (?:the )?trial link to /i,'trial: ')
  const m=text.match(/^(announce|edit (\d{17,20})|topic ([a-z_]+)|trial|preview):\s*([\s\S]+)$/i)
  if(!m)return null
  const kind=m[1].toLowerCase().split(' ')[0],value=m[4].trim()
  if(!value)return null
  if(kind==='preview')return /^(on|off)$/.test(value)?{kind,value}:null
  if(kind==='trial')return /^https:\/\/kobesbettinghub\.com\/(join|membership)?$/.test(value)?{kind,value}:null
  const r=rules.find(x=>x.kind===(m[3]||'announcements').toUpperCase())
  if(!r||kind==='topic'&&value.length>1024)return null
  return {kind,value,channel:r.id,name:r.name,message:m[2]}
 }
 async function execute(a){
  if(['trial','preview'].includes(a.kind)){
   run('INSERT OR REPLACE INTO help_settings VALUES(?,?)',a.kind,a.value)
   return 'saved in companion'
  }
  const channel=client.guilds.cache.get(guild)?.channels.cache.get(a.channel)
  if(!channel||channel.guildId!==guild||/staff|approval|master.board|review/i.test(channel.name))throw Error()
  if(a.kind==='topic'){await channel.setTopic(a.value);return 'topic updated'}
  const body={content:a.value,allowedMentions:{parse:[]}}
  if(a.kind==='announce')return (await channel.send(body)).id
  const message=await channel.messages.fetch(a.message)
  if(message.author.id!==client.user.id||message.webhookId)throw Error()
  return (await message.edit(body)).id
 }
 async function command(user,data,send){
  if(!owner||user.id!==owner)return send(403,{error:'Private.'})
  if(data.op==='ask'&&clean(data.text)){
   const text=clean(data.text),a=parse(text)
   run('INSERT INTO owner_commands(id,owner,prompt,answer,action,state,created) VALUES(?,?,?,?,?,?,?)',randomUUID(),owner,text,
    a?'Review '+a.kind+' • '+(a.name||'companion')+'\n'+a.value:insight(db,text,rules),a?JSON.stringify(a):null,a?'pending':'answered',now())
  }else if(['confirm','cancel'].includes(data.op)&&typeof data.id==='string'){
   const c=db.prepare("UPDATE owner_commands SET state=?,decided=? WHERE id=? AND owner=? AND state='pending' AND created>? RETURNING *").get(data.op==='confirm'?'executing':'cancelled',now(),data.id,owner,now()-600000)
   if(!c)return send(409,{error:'Expired or already handled.'})
   if(data.op==='confirm'){
    try{const receipt=await execute(JSON.parse(c.action));run("UPDATE owner_commands SET state='done',receipt=? WHERE id=?",receipt,c.id)}
    catch{run("UPDATE owner_commands SET state='unverified',receipt='Check Discord and bot permissions before retrying.' WHERE id=?",c.id)}
   }
  }else if(data.op)return send(400,{error:'Check command.'})
  run("UPDATE owner_commands SET state='expired' WHERE state='pending' AND created<=?",now()-600000)
  return send(200,{log:all('SELECT id,prompt,answer,state,receipt FROM owner_commands WHERE owner=? ORDER BY rowid DESC LIMIT 25',owner).reverse()})
 }
 return {owner,support,command,tick,setting,stop:()=>clearInterval(timer)}
}
module.exports={help}
