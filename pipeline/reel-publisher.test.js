'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {phoenixDate}=require('./instagram-meme-nightly');
const {fanout,deliver}=require('./reel-publisher');
test('disabled unless explicitly enabled',async()=>{
  assert.deepEqual(await deliver(null,phoenixDate(),null,{}),{status:'off'});
});
test('independent durable claims, concurrent retry, consent, auth repair and uncertain upload',async t=>{
  const root=await fs.mkdtemp(require('node:path').join(require('node:os').tmpdir(),'publish-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const meta={sourceId:'1234567890',digest:'abcd',day:phoenixDate()};
  const env={AUTO_POST:'true',SOCIAL_POST_APPROVAL_CHANNEL_ID:'private'};
  const context={env,meta,channel:{id:'private'}};
  const calls={instagram:0,youtube:0,tiktok:0};
  let authorized=false;
  const adapters={
    instagram:async()=>async()=>{calls.instagram++;throw Error('timeout');},
    youtube:async()=>{if(!authorized)throw Error();return async()=>{calls.youtube++;return {status:'published',postId:'id',publicUrl:'url'};};},
    tiktok:async()=>async()=>{calls.tiktok++;return {status:'published'};}
  };
  const run=()=>fanout(root,context,adapters);
  const first=await run();
  assert.deepEqual(first.map(r=>r.status),['unconfirmed','preflight failed','creator consent required']);
  authorized=true;
  env.TIKTOK_APPROVED_DIGEST=meta.digest;
  await Promise.all([run(),run(),run()]);
  const rows=await run();
  assert.deepEqual(calls,{instagram:1,youtube:1,tiktok:1});
  assert.equal(rows[1].publicUrl,'url');
  assert.equal(rows[1].reelId,meta.sourceId);
  assert.equal(rows[0].status,'unconfirmed');
});
