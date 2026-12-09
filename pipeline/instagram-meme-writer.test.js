'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');const {createMemeCopy,safeDraft}=require('./instagram-meme-writer');
test('rejects certainty claims and unreadable or overly long overlays',()=>{assert.equal(safeDraft({usable:true,hook:'Guaranteed win',punchline:'',caption:'hi'}),null);assert.equal(safeDraft({usable:false,hook:'hi',punchline:'',caption:'hi'}),null);assert.ok(safeDraft({usable:true,hook:'When the parlay hits',punchline:'',caption:'We celebrate'}));});
test('writer fails closed on missing budget and records a genuine draft request',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'kbh-copy-')),frame=path.join(dir,'frame.jpg');await fs.writeFile(frame,Buffer.from('fixture'));
 const calls=[];const db={openAIBudgetStatus:async()=>({allowed:true}),recordSourcePost:async()=> 'source',startExtractionRun:async()=> 'run',sha256:()=> 'hash',usageFromResponse:()=>({inputTokens:10,outputTokens:5}),estimateOpenAICost:()=>0.001,finishExtractionRun:async(...args)=>calls.push(args)};
 const input={source:{sourceId:'123456',sourceAccount:'account',permalink:'https://www.instagram.com/reel/abc/'},framePaths:[frame],env:{OPENAI_API_KEY:'fixture'},db};
 try{assert.equal((await createMemeCopy({...input,canSpend:async()=>false})).reason,'budget_unavailable');
 const result=await createMemeCopy({...input,canSpend:async()=>true,request:async()=>Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({usable:true,hook:'When the parlay hits',punchline:'',caption:'We celebrate',reason:''})}]}]})});
 assert.equal(result.status,'draft');assert.equal(calls[0][1].status,'SUCCEEDED');
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('holds meme generation while the existing shared provider budget is near its limit',async()=>{
 let called=false;const db={openAIBudgetStatus:async()=>({allowed:true,usage:{dailyRequests:75},limits:{dailyRequests:100}})};
 const result=await createMemeCopy({source:{sourceId:'123456',sourceAccount:'account',permalink:'https://www.instagram.com/reel/abc/'},framePaths:['/unused'],env:{OPENAI_API_KEY:'fixture'},db,canSpend:async()=>{called=true;return true;}});
 assert.equal(result.reason,'budget_unavailable');assert.equal(called,false);
});
