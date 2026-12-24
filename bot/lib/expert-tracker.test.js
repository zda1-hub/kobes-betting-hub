const test = require('node:test');
const assert = require('node:assert/strict');
const {tracker,dailyTracker} = require('./expert-tracker');
const start='2026-12-17', end='2026-12-23';
function record(name,w,l,id='2') {
  return Array.from({length:w+l},(_,i)=>({
    source_name:name, selection:name+i, operating_date:end, wager_scope:'individual',
    status:'GRADED',published_at:end+'T10:00Z',post_reference:'https://discord.com/channels/1/'+id+'/'+i,
    result:i<w?'W':'L',result_verified_at:end+'T23:30Z',result_verified_source:'https://www.espn.com/boxscore'
  }));
}
const render = rows => tracker(rows,start,end,'2',['3']);
test('a losing week still shows experts, writeups and all decisions',()=>{
  const text=render([...record('A',1,9),...record('B',1,2,'3'),...record('Free',10,0,'4')]);
  assert.match(text,/All experts 1-9 \(10%\)/);
  assert.match(text,/Kobe writeups\*\* 1-2/);
  assert.match(text,/Overall · 2-11 \(15.4%\)/);
  assert.doesNotMatch(text,/🥇|Free/);
});
test('standouts above 55% only, full denominator, distinct plays, excluded outcomes',()=>{
  const rows=[...record('A',6,4),...record('B',11,9),...record('C',9,0),...record('D',8,2)];
  rows.push({...rows[0]}, {...rows[1],operating_date:'2026-12-16'});
  rows.push({...record('D',11,0)[10],result_verified_at:''});
  rows.push({...record('P',1,0)[0],result:'P'},{...record('V',1,0)[0],result:'V'});
  const text=render(rows);
  assert.match(text,/🥇 \*\*A\*\* 6-4 \(60%\)/);
  assert.doesNotMatch(text,/🥈/);
  assert.match(text,/Everyone else combined 28-11/);
  assert.match(text,/Overall · 34-15/);
  assert.match(text,/1 push · 1 void · 1 unresolved/);
});
test('morning Arizona run, concurrency and restart do not duplicate or ping',async()=>{
  const log=new Map(),messages=[];
  const opts={destination:'7',guildId:'1',expertId:'2',writeups:['3'],history:async()=>log,
    channelFor:async()=>({name:'recaps',guildId:'1',send:async m=>{
      messages.push(m);log.set(m.embeds[0].footer.text,m);
    }}),load:async(a,b)=>{assert.deepEqual([a,b],[start,end]);return record('A',0,10);}};
  const run=dailyTracker(opts),now=new Date('2026-12-24T14:30Z');
  await run(new Date('2026-12-24T14:29Z'));
  await dailyTracker({...opts,destination:''})(now);
  assert.equal(messages.length,0);
  await assert.rejects(dailyTracker({...opts,channelFor:async()=>({name:'announcements',guildId:'1'})})(now));
  await Promise.all([run(now),run(now)]);
  await dailyTracker(opts)(new Date('2026-12-25T01:00Z'));
  assert.equal(messages.length,1);
  assert.deepEqual(messages[0].allowedMentions.parse,[]);
  assert.match(messages[0].embeds[0].description,/0-10/);
});

test('empty or unrelated logs cannot produce an invented zero record',()=>{
  assert.equal(render([]),null);
  assert.equal(render(record('Free',10,0,'4')),null);
});
