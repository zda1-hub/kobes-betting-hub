'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {blindSplit, dailyPreview, previewCopy} = require('./blind-preview');

test('only bounded numbers from complete claims reach the preview', () => {
  assert.deepEqual(blindSplit('over 7/L10'), {kind:'play',hits:7,n:10});
  assert.deepEqual(blindSplit('hit in 7 of the last 10 games.'), {kind:'play',hits:7,n:10});
  for (const line of ['Over 121.5','hit in 9 of last 7','over 4/L4','hit in 7 of last 10 at home','missed over 7/L10'])
    assert.equal(blindSplit(line), null);
  const copy = previewCopy({...blindSplit('over 7/L10'), player:'Secret',odds:'-115'});
  assert.match(copy, /7 of 10 hit \(70%\)/);
  assert.match(copy, /vip writeups/);
  assert.match(copy,/https:\/\/kobesbettinghub.com\/$/);
  assert.doesNotMatch(copy,/Secret|-115/);
});
test('no preview from unverified outcomes, concurrent views share one anonymous Phoenix snapshot across restarts',async t=>{
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'kbh-blind-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const rows = Array.from({length:10}, (_,i)=>({
    post_reference:'https://discord.com/channels/10/20/'+i,
    published_at:'2026-12-26T16:00:00Z',operating_date:'2026-12-26',
    source_name:'Private Source',pick_id:'pick'+i,selection:'Secret '+i,
    status:'GRADED',wager_scope:'individual',result:i<8?'W':'L',
    result_verified_at:'2026-12-26T20:00:00Z',result_verified_source:'https://www.espn.com/'
  }));
  const config={root,guild:'10',experts:['20'],writeups:[],now:new Date('2026-12-28T06:59Z'),readRows:async()=>rows};
  assert.equal(await dailyPreview({...config,readRows:async()=>rows.map(r=>({...r,result_verified_source:''}))}),null);
  assert.equal(await dailyPreview({...config,guild:'11'}),null);
  const samples=await Promise.all([dailyPreview(config),dailyPreview(config)]);
  const expected={kind:'source',n:10,hits:8};
  assert.deepEqual(samples,[expected,expected]);
  assert.deepEqual(await dailyPreview({...config,readRows:async()=>[]}),expected);
  assert.equal(await dailyPreview({...config,now:new Date('2026-12-28T07:00Z'),readRows:async()=>[]}),null);
  assert.doesNotMatch(await fs.readFile(path.join(root,'trends/blind-preview/2026-12-27.json'),'utf8'),/Private|Secret|pick/);
});
