'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {dailyCopy}=require('./instagram-meme-writer');
const {draftTick}=require('./instagram-meme-nightly');
const {rank}=require('./daily-reel-pool');
const {crossNiche}=require('./daily-reel-pools.json');

test('sample caption passes with footer, restricted variants held',()=>{
  const draft={usable:true,top:5,bottom:25,left:0,right:0,
    lines:['asked my boy which dog','he was betting tonight','he sent me game film'],hook:'i got him over 1.5 steals'};
  assert.ok(dailyCopy(draft).caption.endsWith('21+ | not a guarantee'));
  for(const bad of ['lock','bet365','draft kings','profit','$','a—b','a-b','a−b']){
    assert.equal(dailyCopy({...draft,hook:bad}),null);
    assert.equal(dailyCopy({...draft,lines:[bad,'game film']}),null);
  }
});
test('relative ranking and rolling mix use real scan metrics',()=>{
  const clips=[{sourceAccount:'bleacherreport',followers:22299974,likes:22431,views:2070866},
    {sourceAccount:'fuckjerry',followers:16645877,likes:311813,views:7515897}];
  const history=Array(7).fill({cross:true});
  assert.deepEqual(rank(clips,crossNiche,history),[clips[1],clips[0]]);
  assert.deepEqual(rank(clips,crossNiche,[]),[clips[1]]);
});
test('nightly delivery is explicit and never republishes existing drafts',async()=>{
  for(const flag of [undefined,'false','1','true']){
    let calls=0;
    for(const status of ['draft','already drafted']){
      await draftTick({env:{AUTO_POST:flag},build:async()=>({status}),reviewBatch:async()=>calls++});
    }
    assert.equal(calls,flag==='true'?1:0);
  }
});
