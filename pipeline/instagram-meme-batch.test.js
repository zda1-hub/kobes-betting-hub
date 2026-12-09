'use strict';
const test=require('node:test'),assert=require('node:assert/strict');const {nextDate,runMemeBatch}=require('./instagram-meme-batch');
test('next day crosses a year correctly',()=>{assert.equal(nextDate('2026-12-31'),'2027-01-01');assert.throws(()=>nextDate('2026-02-30'));});
test('only processes available qualified candidates, excludes prior decisions and caps drafts at four',async()=>{
 let prepared=[];const query=async(sql)=>sql.includes('INSERT INTO instagram_meme_preparation_runs')?{rows:[{}]}:sql.includes('SELECT source_id')?{rows:[{source_id:'100000'}]}:{rows:[]};
 const candidates=Array.from({length:7},(_,i)=>({sourceId:String(100000+i),mediaAvailable:true,views:200000,likes:10000,comments:1000,interactionsPerFollower:.1,permalink:'https://www.instagram.com/reel/abc/'}));
 const result=await runMemeBatch({report:{candidates},day:'2026-12-08',query,channel:{},submittedBy:'123456789012345678',env:{OPENAI_API_KEY:'fixture'},prepare:async({candidate})=>{prepared.push(candidate.sourceId);return{status:'pending',messageId:'123'};}});
 assert.equal(result.reviewCards,4);assert.deepEqual(prepared,['100001','100002','100003','100004']);
});
test('does not send duplicate batches',async()=>{let called=false;const result=await runMemeBatch({report:{candidates:[]},day:'2026-12-08',query:async()=>({rows:[]}),channel:{},submittedBy:'123456789012345678',env:{OPENAI_API_KEY:'fixture'},prepare:async()=>{called=true;}});assert.equal(result.status,'already_attempted');assert.equal(called,false);});
test('stops preparing candidates once the spending guard blocks a request',async()=>{
 let calls=0;const query=async(sql)=>sql.includes('INSERT INTO instagram_meme_preparation_runs')?{rows:[{}]}:{rows:[]};
 const candidates=Array.from({length:5},(_,i)=>({sourceId:String(100000+i),mediaAvailable:true,views:200000,likes:10000,comments:1000,interactionsPerFollower:.1}));
 const result=await runMemeBatch({report:{candidates},day:'2026-12-08',query,channel:{},submittedBy:'123456789012345678',env:{OPENAI_API_KEY:'fixture'},prepare:async()=>{calls++;return {status:'held',reason:'budget_unavailable'};}});
 assert.equal(calls,1);assert.equal(result.held,1);
});
