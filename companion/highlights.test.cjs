'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {readFileSync}=require('node:fs')
const {join}=require('node:path')
const {highlights,rooms}=require('./lib/highlights.cjs')
const now=Date.parse('2026-12-28T22:00Z'),ttl=36*3600000
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
function card(n,kind='expert',score=n,publishedAt=now-n*1000){
 return {id:n.toString(16).padStart(64,'0'),kind,title:'Test '+kind,selection:'Test selection '+n,
  result:'Final '+n,source:'Test source',period:'12/28',score,publishedAt,expiresAt:publishedAt+ttl,image:png}
}
function fixture(t){
 const db=new DatabaseSync(':memory:')
 db.exec(readFileSync(join(__dirname,'schema.sql'),'utf8'))
 const guild='guild',env={BOARD_BOT_ID:'service'}
 const remote=new Map(),pins=new Set(),requests=[]
 let clock=now,serial=0
 const api={
  get:async path=>path.endsWith('/messages')
   ?[...remote].filter(([key])=>key.startsWith(path+'/')).map(([,v])=>v)
   :{guild_id:guild,parent_id:'1587240452107800657',permission_overwrites:[
    {type:0,id:guild,deny:'1024',allow:'0'},{type:1,id:env.BOARD_BOT_ID,allow:'1024',deny:'0'}]},
  post:async(path,{body,files})=>{
   const id=String(++serial)
   requests.push({path,body,files})
   remote.set(path+'/'+id,{id,author:{id:env.BOARD_BOT_ID},content:body.content,timestamp:new Date(clock).toISOString()})
   return {id}
  },
  patch:async(path,{body})=>{assert.ok(remote.has(path));remote.get(path).content=body.content},
  put:async path=>pins.add(path),
  delete:async path=>{
   if(path.includes('/pins/'))return pins.delete(path)
   pins.delete(path.replace('/messages/','/pins/'))
   remote.delete(path)
  }
 }
 const h=highlights({db,guild,env,io:{emit(){}},api,now:()=>clock})
 h.stop()
 t.after(()=>db.close())
 const snapshot=(cards,asOf=clock)=>h.ingest({type:'stats',stats:{asOf,sources:[]},activeIds:cards.map(c=>c.id)})
 const submit=c=>h.ingest({type:'card',card:c})
 const load=cards=>{snapshot(cards);cards.forEach(submit)}
 return {...h,api,remote,pins,requests,at:n=>clock=n,snapshot,submit,load}
}

test('ingest requires current ledger eligibility, matching expiry and PNG, with explicit regeneration',t=>{
 const h=fixture(t),a=card(1)
 assert.throws(()=>h.submit(a))
 assert.deepEqual(h.snapshot([a]).regenerate,[a.id])
 assert.throws(()=>h.submit({...a,image:'broken'}))
 assert.throws(()=>h.submit({...a,expiresAt:a.expiresAt+1}))
 assert.throws(()=>h.snapshot([],now-1))
 h.submit(a)
 assert.deepEqual(h.snapshot([a]).regenerate,[])
 h.act({id:a.id,op:'regenerate'},'admin')
 assert.deepEqual(h.snapshot([a]).regenerate,[a.id])
 h.submit({...a,result:'Updated final'})
 assert.equal(h.list(false).feed[0].result,'Updated final')
 assert.equal(h.list(false).archive,undefined)
 assert.equal(h.list(false).events,undefined)
 assert.ok(h.image(a.id,false))
})

test('25-card target favors actual wins, then streaks then trends, with distinct feature overrides',t=>{
 const h=fixture(t),newest=card(1,'trend',120),run=card(2,'streak',100)
 const plays=Array.from({length:22},(_,i)=>card(i+3,i%2?'expert':'writeup'))
 h.load([newest,run,...plays,card(25,'trend',1),card(26,'trend',1)])
 const ids=()=>h.list(false).featured.map(c=>c.id)
 assert.deepEqual(h.list(false).feed.map(c=>c.id),[...plays,run,newest,card(25,'trend')].map(c=>c.id))
 assert.deepEqual(ids(),[newest.id,run.id,plays.at(-1).id])
 h.act({op:'feature',id:plays[0].id},'admin')
 assert.equal(ids()[0],plays[0].id)
 h.act({op:'remove',id:newest.id},'admin')
 assert.ok(!ids().includes(newest.id))
 assert.equal(h.list(false).trends.length,3)
 h.act({op:'auto',id:newest.id},'admin')
 assert.ok(ids().includes(newest.id))
})

test('duplicate events preserve original expiry, both rooms receive a single graphic and corrections update in place',async t=>{
 const h=fixture(t),a=card(9,'writeup')
 h.load([a]);h.submit(a)
 await Promise.all([h.tick(),h.tick()])
 assert.equal(h.remote.size,2)
 assert.deepEqual(new Set(h.requests.map(x=>x.path)),new Set([rooms.all,rooms.writeup].map(r=>'/channels/'+r+'/messages')))
 for(const r of h.requests){
  assert.deepEqual(r.body.allowed_mentions,{parse:[]})
  assert.deepEqual(r.files[0].data,Buffer.from(png,'base64'))
 }
 h.at(now+60000)
 h.submit({...a,result:'Corrected',publishedAt:now+60000,expiresAt:now+60000+ttl})
 await h.tick()
 assert.equal(h.requests.length,2)
 assert.equal(h.list(false).feed[0].expiresAt,a.expiresAt)
 assert.ok([...h.remote.values()].every(m=>m.content.includes('Corrected')))
 assert.equal(new Set(h.requests.map(r=>r.body.nonce)).size,2,'Discord delivery nonce must be scoped to its room')
})

test('app and Discord share 36-hour cutoff, promote next feature, retain archive and retry failed deletion',async t=>{
 const h=fixture(t),a=card(40,'expert',900),b=card(1,'streak',20)
 h.load([a,b]);await h.tick()
 const featured=()=>[...h.pins].map(path=>h.remote.get(path.replace('/pins/','/messages/'))?.content)
 assert.equal(featured().length,1);assert.ok(featured()[0].includes(a.id))
 h.at(a.expiresAt-1);await h.tick()
 assert.equal(h.list(false).feed.length,2)
 assert.equal(h.remote.size,4)
 const del=h.api.delete
 let fail=true
 h.api.delete=async path=>{
  if(fail&&path.includes(rooms.expert)){fail=false;throw Object.assign(Error(),{code:503})}
  return del(path)
 }
 h.at(a.expiresAt);await h.tick()
 assert.equal(h.list(false).feed.length,1)
 assert.ok(!h.image(a.id,false))
 assert.ok(h.image(a.id,true))
 assert.equal(h.list(true).archive[0].id,a.id)
 assert.equal(h.list(true).discord.pendingDeletion,1)
 assert.equal(h.list(true).discord.failed,1)
 assert.ok(featured().some(content=>content?.includes(b.id)))
 h.at(a.expiresAt+2500);await h.tick()
 assert.equal(h.list(true).discord.pendingDeletion,0)
 assert.equal(h.remote.size,2)
 h.at(b.expiresAt);await h.tick()
 assert.equal(h.remote.size,0);assert.deepEqual(h.list(false).featured,[])
 assert.equal(h.list(true).archive.length,2)
})

test('ledger suppression retracts a corrected card from both rooms and hides the graphic from members',async t=>{
 const h=fixture(t),a=card(5)
 h.load([a]);await h.tick()
 h.snapshot([])
 assert.deepEqual(h.list(false).feed,[])
 assert.ok(!h.image(a.id,false))
 await h.tick();assert.equal(h.remote.size,0)
 assert.throws(()=>h.submit(a))
 assert.ok(h.image(a.id,true))
})

test('public permissions block sends and manual retry rechecks channel privacy',async t=>{
 const h=fixture(t),a=card(1)
 h.load([a])
 const get=h.api.get
 h.api.get=async path=>({...await get(path),permission_overwrites:[]})
 await h.tick()
 assert.equal(h.remote.size,0)
 assert.equal(h.list(true).discord.failed,2)
 h.api.get=get
 h.act({id:a.id,op:'retry'},'admin')
 await h.tick();assert.equal(h.remote.size,2)
})

for(const expire of [false,true]){
 test('ambiguous Discord receipt is reconciled '+(expire?'even when expired':'without repost'),async t=>{
  const h=fixture(t),a=card(1)
  h.load([a])
  const post=h.api.post
  h.api.post=async(...args)=>{await post(...args);throw Object.assign(Error(),{code:'ETIMEDOUT'})}
  await h.tick();assert.equal(h.remote.size,2)
  h.api.post=post
  h.at(expire?a.expiresAt:now+3000)
  await h.tick()
  assert.equal(h.requests.length,2)
  assert.equal(h.remote.size,expire?0:2)
  assert.equal(h.list(true).discord.failed,0)
 })
}

test('expiry preempts pin backoff while failed deletes keep exponential retry delays',async t=>{
 const h=fixture(t),a=card(1)
 h.load([a])
 h.at(a.expiresAt-1)
 h.api.put=async()=>{throw Error('Pin unavailable')}
 await h.tick()
 let attempted=0
 const del=h.api.delete
 h.api.delete=async path=>{attempted++;throw Error('Delete unavailable')}
 h.at(a.expiresAt)
 await h.tick()
 assert.equal(attempted,2)
 assert.equal(h.list(true).discord.pendingDeletion,2)
 h.at(a.expiresAt+1999);await h.tick()
 assert.equal(attempted,2)
 h.at(a.expiresAt+4000);await h.tick()
 assert.equal(attempted,4)
 h.api.delete=del
 h.at(a.expiresAt+12000);await h.tick()
 assert.equal(h.remote.size,0)
})

test('ledger suppression during a room check prevents either queued send',async t=>{
 const h=fixture(t),a=card(9),get=h.api.get
 h.load([a])
 h.api.get=async path=>{h.snapshot([]);return get(path)}
 await h.tick()
 assert.equal(h.requests.length,0)
 assert.equal(h.remote.size,0)
})

test('correction during permission check and suppression during POST never leave a stale card or pin',async t=>{
 const h=fixture(t),a=card(19),get=h.api.get,post=h.api.post
 h.load([a])
 h.api.get=async path=>{h.submit({...a,result:'Revised'});return get(path)}
 h.api.post=async(...args)=>{const result=await post(...args);h.snapshot([]);return result}
 await h.tick()
 assert.equal(h.requests.length,1)
 assert.match(h.requests[0].body.content,/Revised/)
 assert.equal(h.remote.size,0)
 assert.equal(h.pins.size,0)
})
