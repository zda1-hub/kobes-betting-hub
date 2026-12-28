const test=require('node:test');
const assert=require('node:assert/strict');
const {database}=require('./server.cjs');
const {corrections}=require('./lib/correction.cjs');
const guild='1215407647155683358',bot='111111111111111111';
const actor={id:'222222222222222222',admin:true,vip:true};
const request={id:'a'.repeat(64),reason:'Please review the final result',evidence:'https://www.espn.com/fixture/test'};
function setup(t){
  const db=database(':memory:');t.after(()=>db.close());
  const details={selection:'Test fixture',result:'W',pickId:'kbhtest',source:'test'};
  db.prepare('INSERT INTO highlights(id,published,expires,details,png) VALUES(?,0,129600000,?,?)').run(request.id,JSON.stringify(details),Buffer.alloc(0));
  const room={name:'social-post-approvals',type:0,id:'1570287328918896680',guild_id:guild,permission_overwrites:[
    {type:0,id:guild,deny:'1024',allow:'0'},{type:0,id:'1539104364445048844',deny:'0',allow:'1024'}]};
  const deliveries=[];
  const api={get:async()=>room,post:async(url,{body})=>{
    deliveries.push(body);return {id:'test-only',channel_id:room.id,author:{id:bot}};
  }};
  return {db,room,deliveries,api,review:corrections({db,env:{BOARD_BOT_ID:bot},guild,api})};
}
test('one grade review reaches private staff, with no mentions or changes to records',async t=>{
  const {db,review,deliveries}=setup(t);
  const result=await review.request(actor,request);
  assert.equal(result.status,'sent');
  assert.equal((await review.request(actor,request)).messageId,result.messageId);
  assert.equal(deliveries.length,1);
  assert.deepEqual(deliveries[0].allowed_mentions,{parse:[]});
  assert.match(deliveries[0].content,/kbhtest/);
  assert.equal(JSON.parse(db.prepare('SELECT details FROM highlights').get().details).result,'W');
  assert.equal(review.list(actor).length,1);
});
test('rejects invalid evidence, non-staff and unsafe approval room',async t=>{
  const {room,review,deliveries}=setup(t);
  await assert.rejects(review.request({...actor,admin:false},request));
  assert.throws(()=>review.list({...actor,vip:false}));
  await assert.rejects(review.request(actor,{...request,evidence:'https://espn.com.invalid/report'}));
  room.permission_overwrites.push({type:0,id:'general',allow:'1024',deny:'0'});
  assert.equal((await review.request(actor,request)).status,'held');
  assert.equal(deliveries.length,0);
});
test('an uncertain response never causes an automatic duplicate',async t=>{
  const {api,review}=setup(t);
  let n=0;
  api.post=async()=>{n++;throw Error('timeout')};
  for(let i=0;i<2;i++)assert.equal((await review.request(actor,request)).status,'unverified');
  assert.equal(n,1);
});
