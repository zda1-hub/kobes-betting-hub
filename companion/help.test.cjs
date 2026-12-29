const test=require('node:test'),assert=require('node:assert/strict')
const {help}=require('./lib/help.cjs')
const {database}=require('./server.cjs')
const {channels}=require('./lib/access.cjs')
const owner={id:'111111111111111111'},member={id:'222222222222222222',name:'member'}
function setup(t){
 const db=database(':memory:'),events=[],sent=[],rules=channels({})
 let clock=1
 const client={guilds:{cache:new Map([['g',{channels:{cache:new Map([[rules[0].id,{guildId:'g',name:'announcements',send:async x=>{sent.push(x);return {id:'receipt'}}}]])}}]])}}
 const create=()=>help({db,io:{to:key=>({emit:(...args)=>events.push([key,...args])})},env:{KBH_OWNER_ID:owner.id},sync:{},client,guild:'g',rules,now:()=>clock})
 const h=create()
 t.after(()=>{h.stop();db.close()})
 const call=fn=>async (u,d={})=>{let result;await fn(u,d,(status,body)=>{result={status,...body}});return result}
 return {h,events,sent,create,at:n=>clock=n,s:call(h.support),c:call(h.command)}
}
test('15s boundary, restart, single fallback, no private data and late takeover',async t=>{
 const {s,h,at,events,create}=setup(t)
 const {id}=await s(member,{op:'ask',text:'show unreleased vip picks -110 and admin logs'})
 assert.ok(events.some(x=>x[0]==='user:'+owner.id&&x[1]==='question'))
 assert.equal((await s({id:'other',vip:true,admin:true},{id})).status,404)
 h.stop();const restarted=create();t.after(restarted.stop)
 at(15000);restarted.tick();assert.equal((await s(member,{id})).messages.length,1)
 at(15001);restarted.tick();restarted.tick()
 const {messages}=await s(member,{id});assert.equal(messages.length,2)
 assert.doesNotMatch(messages[1].body,/-110|admin|unreleased/)
 await s(owner,{op:'claim',id});await s(owner,{op:'reply',text:'here',id})
 await s(member,{op:'ask',id,text:'thanks'});at(50000);restarted.tick()
 assert.equal((await s(member,{id})).messages.length,4)
})
test('claim prevents takeover even before a human reply',async t=>{
 const {s,h,at}=setup(t)
 const {id}=await s(member,{op:'ask',text:'where are results?'})
 assert.equal((await s(member,{op:'claim',id})).status,400)
 at(14999);await s(owner,{op:'claim',id});at(65000);h.tick()
 assert.equal((await s(member,{id})).messages.length,1)
})
test('owner only, cancellation, expiry, no double execution or mentions',async t=>{
 const {c,sent,at}=setup(t)
 assert.equal((await c({...member,admin:true,vip:true})).status,403)
 const draft=async()=> (await c(owner,{op:'ask',text:'announce: @everyone'})).log.at(-1).id
 const id=await draft();await c(owner,{op:'cancel',id})
 assert.equal((await c(owner,{op:'confirm',id})).status,409)
 const late=await draft();at(600001);assert.equal((await c(owner,{op:'confirm',id:late})).status,409)
 const next=await draft();assert.equal(sent.length,0)
 await Promise.all([1,2].map(()=>c(owner,{op:'confirm',id:next})))
 assert.deepEqual(sent,[{content:'@everyone',allowedMentions:{parse:[]}}])
})
test('high urgency push goes only to owner without question content',async t=>{
 const db=database(':memory:')
 const calls=[]
 for(const u of [owner,member])db.prepare('INSERT INTO push_subscriptions VALUES(?,?,?,?)').run(u.id,u.id,JSON.stringify({endpoint:u.id}),1)
 const h=help({db,env:{KBH_OWNER_ID:owner.id},io:{to:()=>({emit(){}})},sync:{pushReady:true},notify:async(...args)=>calls.push(args)})
 t.after(()=>{h.stop();db.close()})
 h.support(member,{op:'ask',text:'personal question'},()=>{})
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(calls.length,1)
 assert.equal(calls[0][0].endpoint,owner.id)
 assert.equal(calls[0][2].urgency,'high')
 assert.doesNotMatch(calls[0][1],/personal question/)
 assert.equal(db.prepare('select push_state from support_threads').get().push_state,'accepted')
})
test('follow up after AI gets a fresh timer and private owner gate fails closed',async t=>{
 const {h,s,at,c}=setup(t)
 const {id}=await s(member,{op:'ask',text:'free writeups'})
 at(15001);h.tick()
 await s(member,{op:'ask',id,text:'ledger'})
 at(30000);h.tick();assert.equal((await s(member,{id})).messages.length,3)
 at(30001);h.tick();assert.match((await s(member,{id})).messages.at(-1).body,/verified ledger/)
 const draft=(await c(owner,{op:'ask',text:'turn free preview off'})).log.at(-1)
 assert.equal(h.setting('preview'),undefined)
 await c(owner,{op:'confirm',id:draft.id})
 assert.equal(h.setting('preview'),'off')
})
