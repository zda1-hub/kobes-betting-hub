const test=require('node:test');
const assert=require('node:assert/strict');
const {checkpoint,send}=require('./free-pick-progress');
const now=Date.parse('2026-12-22T01:48Z');
const row={selection:'Josh Downs over 40.5 receiving yards',published_at:'2026-12-21T20:50Z',pick_id:'free1',operating_date:'2026-12-21'};
function fixture(){
  const status={period:1,displayClock:'0:50',type:{state:'in',completed:false,name:'STATUS_IN_PROGRESS'}};
  return {event:{id:'12',date:'2026-12-22T01:15Z'},summary:{header:{competitions:[{id:'12',status}]}},row,league:{path:'football/nfl'},
    entries:[{name:'Josh Downs',category:'receiving',yards:0,receivingTargets:1}],spec:{label:'receiving yards',player:{name:'Josh Downs'},category:'receiving',key:'yards',transform:Number},comparison:{line:40.5,direction:'OVER'},value:(a,k)=>a[k]};
}
test('checkpoints use actual unsigned totals including zero and do not grade',()=>{
  const f=fixture(),s=f.summary.header.competitions[0].status;
  assert.doesNotMatch(checkpoint(f,now).body,/21\+|guarantee/i);
  assert.match(checkpoint(f,now).body,/0 receiving yards on 1 target/);
  s.type.name='STATUS_HALFTIME';s.period=2;f.entries[0].yards=28;
  assert.match(checkpoint(f,now).body,/need 13 yards/);
  s.type.name='STATUS_IN_PROGRESS';s.period=4;
  assert.match(checkpoint(f,now).body,/catch for 13/);
  for(const state of ['pre','post']){s.type.state=state;assert.equal(checkpoint(f,now),undefined);}
});
test('no mismatched game, missing stat, wrong player or final',()=>{
  for(const edit of [x=>x.event.id='wrong',x=>x.entries=[],x=>x.entries[0].name='Other',x=>delete x.entries[0].yards,x=>x.summary.header.competitions[0].status.type.completed=true]){
    const f=fixture();edit(f);assert.equal(checkpoint(f,now),undefined);
  }
});
test('original X parent required, stable D1 id per checkpoint, switch off means no calls',async()=>{
  const env={FREE_PICK_X_SYNC_ENABLED:'true',FREE_PICK_X_PUBLISH_URL:'https://publisher.test',FREE_PICK_X_QUEUE_SECRET:'fixture'};
  const update=checkpoint(fixture(),now),posts=[];
  let active=false;
  const request=async(url,opt)=>{
    if(!opt.body)return active?Response.json({xPostId:'123'}):new Response(null,{status:404});
    posts.push(JSON.parse(opt.body));return Response.json({status:'published'},{status:posts.length===1?201:409});
  };
  await send(row,update,env,()=>assert.fail());
  env.FREE_PICK_X_PROGRESS_ENABLED='true';
  await send(row,update,env,request);assert.equal(posts.length,0);
  active=true;await send(row,update,env,request);await send(row,update,env,request);
  assert.equal(posts[0].id,posts[1].id);assert.match(posts[0].id,/^breakdown-x-123-.+-90$/);
});

function basketball(){
  const f=fixture();
  f.league.path='basketball/nba';
  f.row={...row,selection:'Trae Young over 10.5 rebounds + assists'};
  f.summary.header.competitions[0].status.displayClock='3:16';
  f.entries=[{name:'Trae Young',category:'basketball',rebounds:0,assists:1}];
  f.spec={label:'rebounds + assists',player:{name:'Trae Young'},category:'basketball',key:['rebounds','assists'],sum:true};
  f.comparison.line=10.5;
  return f;
}
test('live NBA quote reacts to pace without repeating the original pick',()=>{
  const f=basketball();
  assert.deepEqual(checkpoint(f,now),{slot:90,body:'Trae needs to pick it up😒'});
  f.entries[0].rebounds=2;
  assert.equal(checkpoint(f,now).body,'keep it going Trae 👀');
  f.entries[0].assists=8;
  assert.equal(checkpoint(f,now).body,'one more Trae 😭');
  f.entries[0].assists++;
  assert.equal(checkpoint(f,now).body,'Trae came through 🤝');
  delete f.entries[0].rebounds;
  assert.equal(checkpoint(f,now),undefined);
});
test('basketball reactions respect direction, push, halftime and late slots',()=>{
  const f=basketball(),s=f.summary.header.competitions[0].status;
  s.period=2;s.type.name='STATUS_HALFTIME';
  assert.deepEqual(checkpoint(f,now),{slot:91,body:'need a big second half from Trae 😭'});
  s.period=4;s.type.name='STATUS_IN_PROGRESS';
  assert.deepEqual(checkpoint(f,now),{slot:92,body:'Trae we’re running out of time 😭'});
  f.comparison.direction='UNDER';
  assert.equal(checkpoint(f,now).body,'stay quiet Trae 🤫');
  f.comparison.line=1;
  assert.equal(checkpoint(f,now).body,'please stop right there Trae 😭');
});
