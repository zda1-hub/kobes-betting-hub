// Local nearest-centroid text classification. Only reviewed answers can leave this module.
const corpus={
 trial:'vip subscription trial upgrade join membership price pricing cost month monthly sign subscribe paid pay',
 picks:'writeup writeups daily free play plays pick picks board breakdown read analysis',
 trend:'trends trend search prop queries stats splits preview limit',
 ledger:'record records results wins winning losses history verified ledger grades graded misses',
 alerts:'alerts notifications push mute pings double phone enable',
 chat:'chat discord community server talk invite',
 account:'refund billing charged charge personal support account password cancel payment card missing access issue human',
 activity:'activity community active users members traffic messages synced counts busy',
 inbox:'support tickets questions waiting logs chats unanswered helpdesk inbox',
 records:'records tracker ledger graded history results synced picks'
}
const words=s=>s.toLowerCase().match(/[a-z]+/g)||[]
function classify(text,labels){
 const query=new Set(words(text))
 return labels.map(key=>{
  const tokens=words(corpus[key])
  return [key,tokens.filter(w=>query.has(w)).length/Math.sqrt(tokens.length)]
 }).filter(([,score])=>score).sort((a,b)=>b[1]-a[1])[0]?.[0]
}
function answer(text,guild,rules,link){
 const topic=classify(text,['account','trial','picks','trend','ledger','alerts','chat'])
 const channel=kind=>{
  const r=rules.find(x=>x.kind===kind&&!x.vip)
  return r?'https://discord.com/channels/'+guild+'/'+r.id:'https://kobesbettinghub.com/'
 }
 const personal="i can’t check personal details here. leave this with the team and skip any passwords, codes or card info."
 if(/refund|charg|billing|password|cancel|personal|payment|account|human/i.test(text))return personal
 return ({
  trial:'vip starts with a 2 day trial. check the renewal terms before joining. '+link,
  picks:'today’s free writeup is here. '+channel('FREE_WRITEUPS'),
  trend:'open trend search for the free preview. vip gets full searches. '+channel('TREND'),
  ledger:'check the verified ledger for graded results. '+channel('LEDGER'),
  alerts:'tap the bell and enable app alerts. check that they work before muting discord.',
  chat:'join the conversation here. '+channel('CHAT'),
  account:personal
 })[topic]||'i can help with free writeups, trend search, results or joining vip. for anything personal, leave it here for the team.'
}
function insight(db,text,rules){
 const topic=classify(text,['inbox','records','activity'])
 if(topic==='inbox'){
  const rows=db.prepare("SELECT name,state,body FROM support_threads t JOIN support_messages m ON m.id=(SELECT max(id) FROM support_messages WHERE thread=t.id AND author='member') ORDER BY updated DESC LIMIT 5").all()
  return rows.map(r=>r.name+' • '+r.state+'\n'+r.body.slice(0,180)).join('\n')||'no questions yet.'
 }
 if(topic==='records'){
  const rows=db.prepare("SELECT body FROM synced_messages WHERE channel_id=? ORDER BY created_at DESC LIMIT 3").all(rules.find(r=>r.kind==='LEDGER')?.id||'')
  return rows.map(r=>{const m=JSON.parse(r.body);return m.text||m.embeds?.[0]?.description||'attachment only'}).join('\n').slice(0,1500)||'no ledger posts synced yet.'
 }
 if(topic==='activity'){
  const counts=db.prepare('SELECT channel_id,count(*) AS n FROM synced_messages WHERE created_at>=? GROUP BY channel_id').all(Date.now()-86400000)
  return 'synced messages in the last 24 hours\n'+(counts.map(x=>rules.find(r=>r.id===x.channel_id)?.name+' • '+x.n).join('\n')||'none recorded')
 }
 return 'ask about activity, support logs or records. to draft a change, use announce: text, edit ID: text, topic chat: text, trial: https://kobesbettinghub.com/ or preview: on/off.'
}
module.exports={answer,insight}
