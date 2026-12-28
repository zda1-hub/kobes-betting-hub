'use strict'
const push = require('web-push')
const defaults = [
  'Daily announcement', 'Daily free pick', 'Pick approvals', 'Expert play submissions',
  'Social media graphics', 'Reels and Shorts', 'Cross-post to X, Instagram, TikTok and Discord',
  'Daily recaps and performance tracking', 'Community engagement', 'Member growth and referrals',
  'VIP promotions', 'Housekeeping and preparation for tomorrow'
]
const pacific = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/Los_Angeles', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', hourCycle:'h23'
})
function local(ms) {
  const {year,month,day,hour}=Object.fromEntries(pacific.formatToParts(ms).map(p=>[p.type,p.value]))
  return {day:year+'-'+month+'-'+day,hour:Number(hour)}
}
function shift(day,n) {
  const d = new Date(day+'T00:00:00Z')
  d.setUTCDate(d.getUTCDate()+n)
  return d.toISOString().slice(0,10)
}
function createOperations({db, io, env=process.env, sync, now=Date.now, notify=(...args)=>push.sendNotification(...args)}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ops_days(day TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS ops_tasks(
      day TEXT NOT NULL REFERENCES ops_days(day), id INTEGER NOT NULL, title TEXT NOT NULL,
      assignee TEXT NOT NULL DEFAULT '', completed INTEGER, actor TEXT,
      version INTEGER NOT NULL DEFAULT 1, removed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(day,id)
    );
    CREATE TABLE IF NOT EXISTS ops_people(id TEXT PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ops_reminders(
      day TEXT NOT NULL, admin TEXT NOT NULL, state TEXT NOT NULL, last_try INTEGER NOT NULL,
      PRIMARY KEY(day,admin)
    );
    CREATE TABLE IF NOT EXISTS ops_events(
      day TEXT NOT NULL, task INTEGER NOT NULL, actor TEXT NOT NULL, at INTEGER NOT NULL,
      action TEXT NOT NULL, snapshot TEXT NOT NULL
    );
  `)
  const run=(q,...args)=>db.prepare(q).run(...args)
  const get=(q,...args)=>db.prepare(q).get(...args)
  const all=(q,...args)=>db.prepare(q).all(...args)
  const admins=[...new Set((env.DISCORD_ADMIN_IDS||'').split(',').map(s=>s.trim()).filter(s=>/^\d{17,20}$/.test(s)))]
  function atomic(fn){
    db.exec('BEGIN IMMEDIATE')
    try{const result=fn();db.exec('COMMIT');return result}
    catch(e){db.exec('ROLLBACK');throw e}
  }
  // New calendar dates snapshot the previous task definitions, never the checkmarks.
  function initialize(day){
    if(get('SELECT day FROM ops_days WHERE day=?',day))return
    atomic(()=>{
      let prev=get('SELECT MAX(day) day FROM ops_days WHERE day<?',day).day
      if(!prev){
        run('INSERT INTO ops_days VALUES (?)',day)
        defaults.forEach((title,i)=>run('INSERT INTO ops_tasks(day,id,title) VALUES (?,?,?)',day,i+1,title))
      }else while(prev<day){
        const next=shift(prev,1)
        run('INSERT INTO ops_days VALUES (?)',next)
        run('INSERT INTO ops_tasks(day,id,title,assignee) SELECT ?,id,title,assignee FROM ops_tasks WHERE day=? AND removed=0',next,prev)
        prev=next
      }
    })
  }
  function totals(start,day){
    const {total,done}=get('SELECT count(*) total,count(completed) done FROM ops_tasks WHERE day BETWEEN ? AND ? AND removed=0',start,day)
    return {total,done,percent:total?Math.round(done*100/total):0}
  }
  function route(user,data,send){
    const fail=(code,error)=>send(code,{error})
    if(!user?.admin)return fail(403,'Team only.')
    if(!data||Array.isArray(data)||typeof data!=='object')return fail(400,'Invalid request.')
    const at=now(),{day:today,hour}=local(at)
    initialize(today)
    const {day=today,op='view',id,version}=data
    if(typeof day!=='string'||!get('SELECT day FROM ops_days WHERE day=?',day))return fail(404,'No checklist for that date.')
    run('INSERT OR REPLACE INTO ops_people VALUES(?,?)',user.id,user.name||user.id)
    const staff=[...new Set([...admins,user.id])].map(id=>({id,name:get('SELECT name FROM ops_people WHERE id=?',id)?.name||id}))
    if(op!=='view'){
      if(day!==today||!data.day)return fail(409,'The date changed. Open today’s list.')
      if(!['add','edit','check','remove'].includes(op))return fail(400,'Unknown task action.')
      if(op!=='add'&&(!Number.isSafeInteger(id)||!Number.isSafeInteger(version)))return fail(400,'Missing task revision.')
      const title=typeof data.title==='string'?data.title.trim():'',assignee=data.assignee??''
      if(['add','edit'].includes(op)){
        if(!title||title.length>140)return fail(400,'Use 1 to 140 characters.')
        if(assignee!==''&&!staff.some(s=>s.id===assignee))return fail(400,'Choose a current team member.')
      }
      if(op==='check'&&typeof data.done!=='boolean')return fail(400,'Check or reopen this task.')
      const changed=atomic(()=>{
        let task=id
        if(op==='add'){
          task=get('SELECT coalesce(max(id),0)+1 n FROM ops_tasks WHERE day=?',day).n
          run('INSERT INTO ops_tasks(day,id,title,assignee) VALUES(?,?,?,?)',day,task,title,assignee)
        }else{
          const where=' WHERE day=? AND id=? AND version=? AND removed=0'
          let result
          if(op==='check')result=run('UPDATE ops_tasks SET completed=?,actor=?,version=version+1'+where,data.done?at:null,data.done?user.id:null,day,id,version)
          if(op==='remove')result=run('UPDATE ops_tasks SET removed=1,version=version+1'+where,day,id,version)
          if(op==='edit')result=run('UPDATE ops_tasks SET title=?,assignee=?,version=version+1'+where,title,assignee,day,id,version)
          if(!result.changes)return false
        }
        const snapshot=get('SELECT * FROM ops_tasks WHERE day=? AND id=?',day,task)
        run('INSERT INTO ops_events VALUES(?,?,?,?,?,?)',day,task,user.id,at,op,JSON.stringify(snapshot))
        return true
      })
      if(!changed)return fail(409,'Someone updated this task. Refresh and try again.')
      for(const uid of admins)io.to('user:'+uid).emit('operations')
    }
    const monday=shift(day,-((new Date(day+'T00:00:00Z').getUTCDay()+6)%7))
    const tasks=all('SELECT t.*,p.name assigned,c.name completedBy FROM ops_tasks t LEFT JOIN ops_people p ON p.id=t.assignee LEFT JOIN ops_people c ON c.id=t.actor WHERE t.day=? AND t.removed=0 ORDER BY t.id',day)
    const reminder=day===today&&hour>=18?tasks.filter(t=>t.completed===null&&(!t.assignee||t.assignee===user.id)).length:0
    return send(200,{day,today,staff,tasks,reminder,first:get('SELECT min(day) day FROM ops_days').day,
      daily:totals(day,day),week:totals(monday,day),month:totals(day.slice(0,8)+'01',day)})
  }
  async function tick(){
    const at=now(),{day,hour}=local(at)
    initialize(day)
    if(hour<18)return
    for(const uid of admins){
      const left=get("SELECT count(*) n FROM ops_tasks WHERE day=? AND removed=0 AND completed IS NULL AND assignee IN ('',?)",day,uid).n
      if(!left)continue
      const prev=get('SELECT * FROM ops_reminders WHERE day=? AND admin=?',day,uid)
      if(prev&&(prev.state==='sent'||prev.last_try>at-900000))continue
      run("INSERT OR REPLACE INTO ops_reminders VALUES(?,?,'pending',?)",day,uid,at)
      if(!prev)io.to('user:'+uid).emit('operations')
      const rows=sync.pushReady?all('SELECT * FROM push_subscriptions WHERE user_id=?',uid):[]
      const result=await Promise.allSettled(rows.map(async r=>{
        try{
          await notify(JSON.parse(r.subscription),JSON.stringify({title:'KBH • Daily operations',body:left+' open '+(left===1?'task':'tasks')+' before midnight Pacific.',url:'/operations',tag:'ops-'+day}),{TTL:300,timeout:8000})
        }catch(e){
          if([404,410].includes(e.statusCode))run('DELETE FROM push_subscriptions WHERE endpoint=?',r.endpoint)
          throw e
        }
      }))
      const state=result.some(r=>r.status==='fulfilled')?'sent':rows.length?'failed':'unavailable'
      run('UPDATE ops_reminders SET state=? WHERE day=? AND admin=?',state,day,uid)
    }
  }
  const check=()=>tick().catch(()=>console.warn('Daily operations reminder unavailable'))
  const timer=setInterval(check,30000)
  timer.unref()
  return {route,tick,stop:()=>clearInterval(timer)}
}
module.exports={createOperations,local}
