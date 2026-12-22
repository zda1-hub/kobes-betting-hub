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
  assert.ok(dailyCopy(draft).caption.endsWith('free picks in the bio link'));
  assert.doesNotMatch(dailyCopy(draft).caption,/21\+|guarantee/i);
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
const fs=require('node:fs/promises');
const path=require('node:path');
const {slots,gapClear}=require('./reel-slots');
async function folder(t){
  const root=await fs.mkdtemp(path.join(require('node:os').tmpdir(),'slots-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  return root;
}
test('Phoenix offsets survive restarts, count and three hour cutoff',async t=>{
  const root=await folder(t);
  const times=await slots(root,'2026-12-21');
  assert.equal(times.length,3);
  assert.deepEqual(await slots(root,'2026-12-21','2'),times.slice(0,2));
  for(const [i,utc] of ['16:00','20:30','00:30'].entries()){
    const offset=(times[i]-Date.parse('2026-12-'+(i===2?'22':'21')+'T'+utc+':00Z'))/60000;
    assert.ok(offset>=5&&offset<=18);
  }
  const dir=path.join(root,'2026-12-21-slot1');
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir,'delivery.claim'),'');
  await fs.writeFile(path.join(dir,'delivery.json'),JSON.stringify({status:'published',confirmedAt:times[0]}));
  assert.equal(await gapClear(root,times[0]+10800000-1),false);
  assert.equal(await gapClear(root,times[0]+10800000),true);
});
test('one attempt per slot across restarts with publishing off by default',async t=>{
  const root=await folder(t);
  const times=await slots(root,'2026-12-21');
  const built=[];
  for(const time of times){
    const tick=()=>draftTick({env:{REEL_DRAFT_ROOT:root},now:new Date(time),
      build:async(_,__,slot)=>{built.push(slot);return {status:'draft'};},
      reviewBatch:()=>assert.fail('posting disabled')});
    await Promise.all([tick(),tick()]);
    await tick();
  }
  assert.deepEqual(built,[1,2,3]);
});
