'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const {runMemeTopup}=require('./instagram-meme-topup');
const day='2026-12-08',env={OPENAI_API_KEY:'fixture',INSTAGRAM_MEME_TOPUP_DATE:day};
const candidates=[{sourceId:'100000',views:200000,likes:50000,comments:2000,mediaAvailable:true,interactionsPerFollower:.1},{sourceId:'100001',views:200000,likes:10000,comments:999,mediaAvailable:true,interactionsPerFollower:.2},{sourceId:'100002',views:200000,likes:10000,comments:1000,mediaAvailable:true,interactionsPerFollower:.3},{sourceId:'100003',views:200000,likes:10000,comments:1000,mediaAvailable:true,interactionsPerFollower:.4},{sourceId:'100004',views:200000,likes:10000,comments:1000,mediaAvailable:true,interactionsPerFollower:.5}];
function setup(){let claims=0,completed;const occupied=['2026-12-09T16:00:00.000Z','2026-12-09T19:00:00.000Z'];const query=async(sql,args)=>{if(sql.startsWith('SELECT status FROM instagram_meme_preparation_runs'))return {rows:[{status:'completed'}]};if(sql.startsWith('INSERT INTO instagram_meme_topup_runs'))return {rows:++claims===1?[{}]:[]};if(sql.startsWith('SELECT source_id'))return {rows:[{source_id:'100000'}]};if(sql.startsWith('SELECT scheduled_at'))return {rows:occupied.map(s=>({scheduled_at:new Date(s)}))};if(sql.startsWith('SELECT COUNT'))return {rows:[{count:11}]};if(sql.startsWith('UPDATE instagram_meme_topup_runs'))completed=args[1];return {rows:[]};};return {query,occupied,get completed(){return completed}};}
test('date-scoped top-up preserves occupied slots, filters metrics, uses budget and avoids repeated batches',async()=>{
 const db=setup(),prepared=[];const options={day,env,query:db.query,channel:{},submittedBy:'123456789012345678',report:{candidates},prepare:async({candidate,scheduledAt,canSpend})=>{assert.equal(await canSpend(),true);prepared.push({id:candidate.sourceId,scheduledAt});db.occupied.push(scheduledAt);return {status:'pending',messageId:'123'};}};
 assert.equal((await runMemeTopup(options)).reviewCards,2);assert.deepEqual(prepared,[{id:'100002',scheduledAt:'2026-12-09T23:00:00.000Z'},{id:'100003',scheduledAt:'2026-12-10T02:00:00.000Z'}]);assert.equal(JSON.parse(db.completed).length,2);assert.equal((await runMemeTopup(options)).status,'already_attempted');
});
test('does not run without matching date, or before the original run completed',async()=>{
 const opts={day,env,channel:{},submittedBy:'123456789012345678',report:{candidates},query:async()=>({rows:[{status:'running'}]})};
 assert.equal((await runMemeTopup(opts)).status,'original_not_complete');await assert.rejects(()=>runMemeTopup({...opts,env:{...env,INSTAGRAM_MEME_TOPUP_DATE:'2026-12-07'}}));
});
test('stops on budget guard and never marks a held candidate as ready',async()=>{
 const db=setup();let calls=0;const result=await runMemeTopup({day,env,query:db.query,channel:{},submittedBy:'123456789012345678',report:{candidates},prepare:async()=>{calls++;return {status:'held',reason:'budget_unavailable'};}});assert.equal(calls,1);assert.equal(result.reviewCards,0);assert.equal(result.held,1);
});
test('a concurrent slot claim is observed before selecting the next slot',async()=>{
 const db=setup(),scheduled=[];const result=await runMemeTopup({day,env,query:db.query,channel:{},submittedBy:'123456789012345678',report:{candidates},prepare:async({scheduledAt})=>{scheduled.push(scheduledAt);db.occupied.push(scheduledAt);return {status:'duplicate'};}});assert.equal(result.reviewCards,0);assert.deepEqual(scheduled,['2026-12-09T23:00:00.000Z','2026-12-10T02:00:00.000Z']);
});
