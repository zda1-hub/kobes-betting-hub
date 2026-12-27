const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {run,day,free,candidate,eligible}=require('./daily-vip-sample');
const time=Date.parse('2026-12-27T17:00Z');
const source='1539055413633228881';
function msg(id='1',extra=''){
  return {id,channel_id:source,type:0,timestamp:new Date(time+Number(id)*1000).toISOString(),
    author:{bot:true,id:'bot'},embeds:[{description:'**George Kittle**\n*San Francisco 49ers*\nOver 66.5 receiving yards (-115)\n\n- He will go INSANE today vs Chiefs\n- Kittle is over in 4/4 without Deebo against teams that allow Top 8 rec yards to TEs the last 3 years'+extra}]};
}
const event={competitions:[{competitors:[{team:{displayName:'San Francisco 49ers'}}]}],date:'2026-12-27T21:25Z',status:{type:{state:'pre'}}};
async function setup(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'dailyvip-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const vip=[msg()],seen=[],posts=[];
  const rest={get:async url=>url.endsWith('/messages')?(url.includes(free)?seen:url.includes(source)?vip:[]):vip.find(m=>url.endsWith('/'+m.id)),
    post:async(url,{body})=>{assert.equal(url,'/channels/'+free+'/messages');posts.push(body);return {id:'posted'};}};
  return {dir,rest,bot:'bot',clock:()=>time+300000,board:async()=>[event],vip,seen,posts};
}
test('dry run preserves signed odds, analysis and tracked button without a claim',async t=>{
  const d=await setup(t),preview=await run(d);
  assert.match(preview.content,/\(-115\)\n\n• He will/);
  assert.match(preview.content,/21\+ \| not a guarantee$/);
  assert.match(preview.components[0].components[0].url,/join\?.*utm_content=daily_vip_writeup/);
  assert.deepEqual(preview.allowed_mentions.parse,[]);
  assert.equal(d.posts.length,0);
  assert.deepEqual(await fs.readdir(d.dir),[]);
});
test('same day concurrent runs, restart, and disk replacement cannot resend',async t=>{
  const d=await setup(t);d.dry=false;
  await Promise.all([run(d),run(d)]);
  await run(d);assert.equal(d.posts.length,1);
  d.seen.push({...d.posts[0],timestamp:new Date(time).toISOString(),author:{id:'bot'}});
  assert.match(await run({...d,dir:path.join(d.dir,'fresh')}),/already posted/);
});
test('unknown send outcome stays claimed',async t=>{
  const d=await setup(t);d.dry=false;
  d.rest.post=async()=>{throw Error('timeout')};
  await assert.rejects(run(d),/timeout/);assert.match(await run(d),/claimed/);
});
test('only pregame, unambiguous, timely, same Phoenix day',()=>{
  const p=candidate(msg(),'bot',time+2000);
  assert.equal(day(Date.parse('2026-12-28T06:59Z')),'2026-12-27');
  assert.equal(day(Date.parse('2026-12-28T07:00Z')),'2026-12-28');
  for(const events of [[],[event,event],[{...event,status:{type:{state:'in'}}}],[{...event,date:'2026-12-27T17:30Z'}]])assert.equal(eligible(p,events,time+2000),false);
  assert.equal(eligible(p,[event],Date.parse(event.date)),false);
  assert.equal(eligible(p,[{...event,date:'2026-12-27T17:30:01Z'}],time+2000),true);
});
test('highest score or first qualifying original, reject unsafe or partial copy',async t=>{
  const d=await setup(t);
  d.vip.push(msg('2','\n- Edge: 3%'),msg('3','\n- Edge: 7%'));
  assert.match((await run(d)).content,/Edge: 7%/);
  for(const extra of [' lock',' $20',' profit',' @everyone',' https://example.org','\n**second**\n*team*'])assert.equal(candidate(msg('1',extra),'bot',time+2000),undefined);
  assert.equal(candidate(msg(),'other',time+2000),undefined);
  assert.equal(candidate({...msg(),embeds:[{description:'bare play'}]},'bot',time+2000),undefined);
  d.seen.push({author:{id:'bot'},timestamp:new Date(time).toISOString(),content:'George Kittle Over 66.5 receiving yards',embeds:[]});
  assert.match(await run(d),/no eligible/);
});
