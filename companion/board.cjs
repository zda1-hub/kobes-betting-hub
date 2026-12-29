const {DatabaseSync}=require('node:sqlite')
const {createHash}=require('node:crypto')
const fs=require('node:fs'),path=require('node:path')
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const day=(at=Date.now())=>new Date(Number(at)-25200000).toISOString().slice(0,10)
const labels={free:'Free play',expertX:'Expert recap',writeupX:'Writeups recap',expertStory:'Expert tracker',writeupGraphic:'Writeups graphic',board:'Board release',sweatPoll:'Game poll',welcomePin:'Welcome pin',referralProposal:'Referral proposal only',referralAnnouncement:'Referral reminder',announcement:'Daily announcement',sweatOpener:'Game chat pin',manychat:'Manychat',trackerReview:'Private tracker',trendSample:'Trend preview'}
function store(file){
 const db=new DatabaseSync(file)
 db.exec(`PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS cards(id TEXT PRIMARY KEY,date TEXT,rev TEXT,source TEXT,json TEXT,status TEXT,note TEXT,actor TEXT,updated TEXT);
 CREATE TABLE IF NOT EXISTS audit(id TEXT,rev TEXT,body TEXT,action TEXT,actor TEXT,note TEXT,at TEXT);
 CREATE TABLE IF NOT EXISTS seen(id TEXT PRIMARY KEY);`)
 const read=x=>({...JSON.parse(x.json),rev:x.rev,status:x.status,note:x.note})
 function put(item){
  if(!item.copy?.trim())return
  const body=JSON.stringify(item),source=hash(item)
  db.prepare("INSERT INTO cards VALUES(?,?,?,?,?,'Pending','','',datetime('now')) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev,source=excluded.source,json=excluded.json,status='Pending',actor='',note='',updated=datetime('now') WHERE cards.source<>excluded.source").run(item.id,item.date,source,source,body)
 }
 function decide({id,rev,action,copy,image,note},actor){
  db.exec('BEGIN IMMEDIATE')
  try{
   const old=db.prepare('SELECT * FROM cards WHERE id=?').get(id)
   if(!old||old.rev!==rev||old.status!==(action==='regenerate'?'Denied':'Pending'))throw Error('This version changed. Refresh the board.')
   const item=JSON.parse(old.json)
   if(action==='regenerate') { action='save'; copy=JSON.parse(old.json).copy; note=old.note;image=null }
   if(!['approve','deny','save'].includes(action))throw Error('Invalid decision')
   if(action!=='deny'){
    if(typeof copy!=='string'||!copy.trim()||copy.length>64000)throw Error('Check the copy length')
    if(item.main&&(Array.from(copy).length>=240||/https?:|#/.test(copy)))throw Error('Keep the main post under 240 characters without links or hashtags.')
    item.copy=copy
    if(image){
     if(!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image)||image.length>4200000)throw Error('Choose a PNG, JPEG or WebP below 3 MB.')
     item.media=image;item.video=false
     if(item.missingMedia){delete item.missingMedia}
    }
    if(action==='approve'&&(item.error||item.missingMedia))throw Error(item.error||item.missingMedia)
    if(action==='approve'&&item.expires&&!(Date.parse(item.expires)>Date.now()))throw Error('Game already started.')
   }
   const status={approve:'Approved',deny:'Denied',save:'Pending'}[action],reason=String(note||'').slice(0,240)
   const body=JSON.stringify(item),next=hash([rev,body,status,actor,reason])
   db.prepare("UPDATE cards SET rev=?,json=?,status=?,note=?,actor=?,updated=datetime('now') WHERE id=?").run(next,body,status,reason,actor,id)
   db.prepare("INSERT INTO audit VALUES(?,?,?,?,?,?,datetime('now'))").run(id,rev,body,action,actor,reason)
   db.exec('COMMIT')
  }catch(e){db.exec('ROLLBACK');throw e}
 }
 return {db,put,decide,list:date=>db.prepare('SELECT * FROM cards WHERE date=? ORDER BY rowid DESC').all(date).map(read)}
}
function expand(id,d,date){
 const rows=[],type=id.split('-')[0],title=labels[type]||type
 const add=(part,folder,copy,extra={})=>rows.push({id:id+':'+part,date,folder,title,copy,scheduled:d.scheduledAt||null,...extra})
 if(d.comments&&d.dm){
    d.comments.forEach((copy,i)=>add('comment'+i,'Announcements & promos',copy,{title:'Manychat · public reply '+(i+1)}))
    add('dm','Announcements & promos',d.dm,{title:'Manychat · opt-in DM'})
    return rows
 }
 if(d.options)return d.options.flatMap(o=>expand('spotlight'+o.option+'-'+id,o,date))
 if(d.x_main_post){
  add('main','X posts',d.x_main_post,{main:true,media:d.media_attachment?.source_url||null,missingMedia:d.media_attachment&&!d.media_attachment.source_url?'Verified player photo needed':null})
  const replies=Object.entries(d).filter(([k,v])=>k.startsWith('x_self_reply')&&v)
  for(const [i,[k,v]] of replies.entries())add(k,'X posts',/https?:\/\/kobesbettinghub\.com/i.test(v)?v.replace(/[^\n]*https?:\/\/kobesbettinghub\.com[^\n]*/gi,'join the free discord for today’s play → https://discord.gg/GVG54wNR3V'):v,{title:title+' · reply '+(i+1)})
 }
 const graphic=d.fields||d.graphic||d.graphic_data||d.featured_player||type==='expertStory'
 if(graphic){
   const url=d.fields?.PLAYER_CUTOUT_PNG_URL||d.graphic?.cutout_png_url||d.graphic_data?.player_cutout?.cutout_png_url||d.featured_player?.cutout_png_url
   add('art','Instagram Stories',JSON.stringify(d.fields||d.graphic||d.graphic_data||d,null,2),{media:url||null,missingMedia:'Final graphic needed. Attach a finished image to approve.'})
 }
 if(!rows.length)add('copy',type==='trackerReview'?'Records':'Announcements & promos',d.review_copy||d.text||JSON.stringify(d,null,2),{expires:d.start||null})
 if(d.plays)for(const [i,p] of d.plays.entries())if(p.result==='CASHED'&&p.final_stat)add('win'+i,'Win cards',p.line+'\n'+p.final_stat+'\nkobesbettinghub.com/refer',{title:'Cashed · '+p.player_short,win:true})
 if(type==='free'&&d.x_main_post)add('sweat','Sweat & recap',d.x_main_post.split('\n').slice(0,2).join('\n')+'\nwho’s sweating this with me?',{title:'Pregame • 10 to 15 seconds'})
 if(type==='writeupGraphic')for(const [i,p] of (d.plays||[]).entries()){
   if(['CASHED','MISSED'].includes(p.result)&&p.final_stat)add('recap'+i,'Sweat & recap',p.line+'\n'+p.final_stat+' • '+(p.result==='CASHED'?'cashed ✅':'missed')+'\n'+(p.note||p.reason||''),{title:'Final • '+p.player_short})
 }
 return rows
}
function friday(s,date){
 if(new Date(date+'T12:00Z').getUTCDay()!==5)return
 s.put({id:'friday-'+date,date,folder:'Announcements & promos',title:'Two qualifying referrals',copy:'two friends who each clear their first eligible $32.99 month and the 7 day hold earn you $40 total. that covers a $32.99 vip month with $7.01 left. free trials alone don’t count. us only, 21+. check terms and get your link → https://kobesbettinghub.com/refer'})
}
function reel(id,copy,media,date,scheduled){
 const comment="Free Discord + today's free play in bio"
 const clean=copy.replace(/https?:\/\/\S+/g,'').trim()
 return Object.entries({'Instagram Reels':clean,TikTok:clean+'\nwho else has been here?', 'YouTube Shorts':clean+'\nwhat would you have done?', 'X posts':clean+'\nbe honest, you sweating this too?'}).map(([folder,text])=>({id:id+folder,date,folder,title:'Reel · '+folder,copy:text,comment,media,video:true,scheduled}))
}
function ingest(s,id,d,date){
 for(const card of expand(id,d,date))s.put(card)
}
function local(s,dir){
 if(!dir||!fs.existsSync(dir))return
 for(const name of fs.readdirSync(dir).filter(n=>/^[A-Za-z]+-[\w-]+\.json$/.test(n))){
  const item=path.join(dir,name),state=JSON.parse(fs.readFileSync(item))
  if(!/^\d+$/.test(state.message)||!state.status)continue
  const id=name.slice(0,-5)
  if(state.status!=='PENDING_APPROVAL'){
    s.db.prepare("UPDATE cards SET status='Archived' WHERE substr(id,1,?)=? AND status='Pending'").run(id.length+1,id+':');continue
  }
  const msg=path.join(dir,state.message+'.json')
  const raw=JSON.parse(fs.readFileSync(msg))
  if(raw.id===id)ingest(s,id,raw.d,day(fs.statSync(msg).mtimeMs))
 }
}
module.exports={friday,store,local,expand,day,ingest,reel,hash}
