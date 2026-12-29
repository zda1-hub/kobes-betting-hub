const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {build,ttl}=require('./vip-winners');
const {render}=require('./vip-art');
const {sync}=require('./vip-sync');
const {KOBE_APPROVER_ID}=require('./record-eligibility');
const sharp=require('sharp');
const cfg={guild:'10',experts:['20'],writeups:['30']};
const now=Date.parse('2026-12-28T15:00Z');
function pick(n,result='W',channel='20'){
 const date='2026-12-'+String(n).padStart(2,'0');
 return {pick_id:'row'+n,approver:KOBE_APPROVER_ID,approved_at:date+'T07:00Z',published_at:date+'T08:00Z',
  post_reference:'https://discord.com/channels/10/'+channel+'/'+n,operating_date:date,wager_scope:'individual',status:'GRADED',source_name:'Example',
  sport:'Basketball',league:'NBA',event:'test match',market:'rebounds',selection:'Test Player over 7.5 rebounds',published_line:'7.5',published_odds_american:'-110',units_risked:'1.1',
  result,result_verified_at:date+'T14:00Z',result_verified_source:'Verified final result: https://www.espn.com/nba/game/_/gameId/123'+n,
  score_or_outcome:'Test Player: '+(result==='W'?10:7)+' rebounds'};
}
test('Verified W only, no pushes, losses, voids, duplicates or delayed grades',()=>{
 for(const result of ['P','L','V','PENDING'])assert.deepEqual(build([pick(28,result)],cfg,now).cards,[]);
 for(const change of [{approver:'other'},{result_verified_source:'https://espn.com.example.com/game'},{score_or_outcome:'Postponed to Jan 1'},{result_verified_at:'2027-01-03'}])assert.equal(build([{...pick(28),...change}],cfg,now).cards.length,0);
 assert.equal(build([pick(28),pick(28,'L')],cfg,now).cards.length,0);
 const {cards}=build([pick(28),pick(28)],cfg,now);
 assert.equal(cards.length,1);assert.equal(cards[0].kind,'expert');assert.equal(cards[0].units,1);
 assert.equal(build([pick(28,'W','30')],cfg,now).cards[0].kind,'writeup');
});
test('Separate streaks, same-line samples only, missing odds and pending interrupt',()=>{
 const rows=[pick(23,'L'),...Array.from({length:5},(_,i)=>pick(i+24)),pick(22,'W','30')];
 const {stats,cards}=build(rows,cfg,now);
 assert.equal(stats.sources.length,2);
 const s=stats.sources.find(x=>x.source==='Example');
 assert.equal(s.current,5);assert.equal(s.longest,5);assert.equal(s.last5,'WWWWW');assert.equal(s.units,3.9);
 assert.equal(cards.filter(c=>c.kind==='streak').length,1);
 assert.equal(cards.find(c=>c.kind==='trend').sample,7);
 const changed=rows.map((r,i)=>i===4?{...r,result:'PENDING'}:{...r,published_odds_american:''});
 const b=build(changed,cfg,now);
 assert.equal(b.stats.pending,1);assert.equal(b.cards.some(c=>c.kind==='streak'),false);
 assert.equal(b.cards[0].units,null);assert.equal(b.cards[0].odds,'');
});
test('PNG generation uses shared editorial canvas',async()=>{
 const card=build([pick(28)],cfg,now).cards[0];
 const meta=await sharp(Buffer.from(await render(card),'base64')).metadata();
 assert.deepEqual([meta.format,meta.width,meta.height],['png',1080,1350]);
});
test('Retry render, ambiguous delivery, receipt replay, regenerate, correction and 36h cutoff',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'vip-check-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 let t0=now,regen=[],ids=[],delivered=[],attempt=0;
 const opts={directory,rows:[pick(28)],cfg,clock:()=>t0,draw:async()=>{if(!attempt++)throw Error();return 'png'},
 post:async d=>{if(d.type==='stats'){ids=d.activeIds;return {regenerate:regen}}delivered.push(d.card);if(delivered.length===1)throw Error()}};
 assert.equal((await sync(opts)).generationFailures,1);assert.equal((await sync(opts)).deliveryFailures,1);
 t0+=5000;await sync(opts);await sync(opts);assert.equal(delivered.length,2);assert.deepEqual(delivered[0],delivered[1]);
 regen=ids;await sync(opts);assert.equal(delivered.length,3);
 regen=[];t0=now+ttl-1;await sync(opts);assert.equal(ids.length,1);
 await sync({...opts,rows:[pick(28,'L')]});assert.equal(ids.length,0);
 t0=now+ttl;await sync(opts);assert.equal(ids.length,0);
});
test('read only search fields group identical lines, suppress pending and separate alternates',()=>{
 const other={...pick(26),published_line:'6.5',selection:'Test Player over 6.5 rebounds'};
 const {stats}=build([pick(27),pick(28,'L'),pick(27),pick(25,'PENDING'),other],cfg,now);
 assert.equal(stats.markets.length,2);
 const [m]=stats.markets;
 assert.equal(m.hits,1);assert.equal(m.sample,2);
 assert.deepEqual(m.recent.map(r=>r.result),['L','W']);
 assert.doesNotMatch(JSON.stringify(m),/approver|pick_id|post_reference/);
});
test('canonical winner reaches private correction queue with original ID, then disappears on reversal', async t=>{
 const {DatabaseSync}=require('node:sqlite')
 const db=new DatabaseSync(':memory:')
 db.exec(await fs.readFile(path.join(__dirname,'../../companion/schema.sql'),'utf8'))
 const h=require('../../companion/lib/highlights.cjs').highlights({db,env:{},now:()=>now,io:{emit(){}}})
 const q=require('../../companion/lib/correction.cjs').corrections({db,env:{}})
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'kbh-integration-'))
 t.after(async()=>{h.stop();db.close();await fs.rm(directory,{recursive:true,force:true})})
 const run=result=>sync({rows:[pick(28,result)],cfg,directory,post:b=>h.ingest(b),clock:()=>now})
 await run('W')
 const item=h.list(true).feed[0]
 assert.equal(item.pickId,'row28')
 assert.ok(h.image(item.id,false))
 const r=await q.request({admin:true,vip:true,id:'111111111111111111'},{id:item.id,reason:'please check final stat',evidence:'https://www.espn.com/nba/game/_/gameId/12328'})
 assert.equal(r.status,'held')
 await run('L')
 assert.equal(h.list(false).feed.length,0)
 assert.equal(h.image(item.id,false),undefined)
 assert.ok(h.image(item.id,true))
})
