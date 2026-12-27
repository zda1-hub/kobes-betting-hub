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
  assert.equal(times.length,5);
  assert.deepEqual(await slots(root,'2026-12-21','2'),times.slice(0,2));
  for(const [i,utc] of ['14:00','17:30','21:00','00:30','04:00'].entries()){
    const offset=(times[i]-Date.parse('2026-12-'+(i>=3?'22':'21')+'T'+utc+':00Z'))/60000;
    assert.ok(offset>=5&&offset<=18);
  }
  const dir=path.join(root,'2026-12-21-slot5');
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
  assert.deepEqual(built,[1,2,3,4,5]);
});

test('review history skips yesterday’s rejected footage and today’s paid attempts across slots',async()=>{
  const {reviewedSources}=require('./reel-attempts');
  const seen=await reviewedSources(async sql=>{
    assert.match(sql,/America\/Phoenix/);
    assert.match(sql,/source_posts s ON s.id=r.source_post_id/);
    assert.match(sql,/DRAFT_UNUSABLE/);
    return {rows:[{source_id:'17880405831584619'},{source_id:'17880405831584619'},{source_id:'18162745432515758'}]};
  });
  assert.equal(seen.size,2);
  assert.ok(seen.has('17880405831584619'));
  await assert.rejects(reviewedSources(async()=>null),/history unavailable/);
});
test('word wrapping keeps every word and never relaxes crop or claim checks',()=>{
  const {footageError}=require('./instagram-meme-writer');
  const original={usable:true,lines:['me checking who took my assist away','after i already sent the slip'],hook:'who touched the box score bro',top:30,bottom:18,left:2,right:2};
  const draft=dailyCopy(original);
  assert.equal(draft.lines.join(' '),original.lines.join(' '));
  assert.ok(draft.lines.every(line=>line.length<=28));
  assert.equal(footageError({...original,usable:false}),'footage_rejected');
  assert.equal(footageError({...original,top:31}),'crop_unsafe');
  assert.equal(dailyCopy({...original,top:31}),null);
  assert.equal(dailyCopy({...original,hook:'guaranteed'}),null);
  assert.equal(dailyCopy({...original,lines:['x'.repeat(29),'game']}),null);
});
test('overnight shortage stops retries and reports the actual prepared count',async t=>{
  const root=await folder(t);
  const result=await draftTick({env:{REEL_DRAFT_ROOT:root},now:new Date('2026-12-22T07:06:00Z'),
    build:async(_,__,slot)=>{assert.ok(slot<=2);return {status:slot===1?'draft':'budget_unavailable'};}});
  assert.match(result.status,/1 of 5.*budget_unavailable/);
});

test('prepared slots survive a depleted caption budget without another paid review',async t=>{
  const root=await folder(t);
  const now=new Date();
  const day=require('./instagram-meme-nightly').phoenixDate(now);
  const dir=path.join(root,day+'-slot2');
  await fs.mkdir(dir);
  const env={REEL_DRAFT_ROOT:root,INSTAGRAM_DISCOVERY_ACCOUNT_ID:'test',INSTAGRAM_DISCOVERY_TOKEN:'test',DATABASE_URL:'test',OPENAI_API_KEY:'test'};
  const {daily}=require('./daily-reel');
  assert.deepEqual(await daily(env,null,2),{status:'prepared',target:dir});
  await fs.writeFile(path.join(dir,'delivery.claim'),'claimed');
  assert.equal((await daily(env,null,2)).status,'already drafted');
});

test('five daily windows allow three hours even with jitter, late delivery and midnight rollover',async t=>{
  const root=await folder(t);
  const times=[...await slots(root,'2026-12-27'),...await slots(root,'2026-12-28')];
  for(let i=1;i<times.length;i++)assert.ok(times[i]-times[i-1]>=195*60000);
  await assert.rejects(slots(root,'2026-12-29','6'),/POSTS_PER_DAY/);
  const existing=await slots(root,'2026-12-30','3');
  assert.equal(existing.length,3);
  assert.deepEqual(await slots(root,'2026-12-30'),existing);
});
