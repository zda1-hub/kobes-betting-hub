'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');const {createMemeCopy,safeDraft}=require('./instagram-meme-writer');
test('requires a safe, specific caption and distinct video-relevant tags',()=>{
 const good={usable:true,betting_relevant:false,caption:'that last-second shot had the whole room frozen',hashtags:['#Basketball','#BuzzerBeater','#NBA']};
 assert.equal(safeDraft({...good,caption:'Guaranteed win'}),null);
 assert.equal(safeDraft({...good,hashtags:['#SportsBetting','#BettingMemes','#SportsMemes']}),null);
 assert.equal(safeDraft({...good,hashtags:['#Robotics','#AI','#SportsBetting']}),null);
 assert.equal(safeDraft({...good,caption:'place a bet on that robot'}),null);
 assert.equal(safeDraft({...good,hashtags:['#Basketball','#BuzzerBeater','#BuzzerBeater']}),null);
 assert.equal(safeDraft({...good,usable:false}),null);
 assert.equal(safeDraft(good).caption,'that last-second shot had the whole room frozen\n\n#Basketball #BuzzerBeater #NBA');
 assert.equal(safeDraft({...good,caption:'speed meets the robot',hashtags:['#Robotics','#AI','#Technology','#China']}).caption,'speed meets the robot\n\n#Robotics #AI #Technology #China');
 assert.ok(safeDraft({...good,betting_relevant:true,caption:'the odds changed fast',hashtags:['#SportsBetting','#LiveOdds','#Basketball']}));
});
test('writer fails closed on missing budget and records a genuine draft request',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'kbh-copy-')),frame=path.join(dir,'frame.jpg');await fs.writeFile(frame,Buffer.from('fixture'));
 const calls=[];const db={openAIBudgetStatus:async()=>({allowed:true}),recordSourcePost:async()=> 'source',startExtractionRun:async()=> 'run',sha256:()=> 'hash',usageFromResponse:()=>({inputTokens:10,outputTokens:5}),estimateOpenAICost:()=>0.001,finishExtractionRun:async(...args)=>calls.push(args)};
 const input={source:{sourceId:'123456',sourceAccount:'account',permalink:'https://www.instagram.com/reel/abc/'},framePaths:[frame],env:{OPENAI_API_KEY:'fixture'},db};
 try{assert.equal((await createMemeCopy({...input,canSpend:async()=>false})).reason,'budget_unavailable');
 const result=await createMemeCopy({...input,canSpend:async()=>true,request:async(_url,options)=>{const prompt=JSON.parse(options.body).input[0].content[0].text;assert.match(prompt,/zero betting, sports betting, or KBH tags/);return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({usable:true,betting_relevant:false,caption:'the last shot got everybody standing',hashtags:['#Basketball','#BuzzerBeater','#NBA'],reason:''})}]}]});}});
 assert.equal(result.status,'draft');assert.match(result.caption,/#BuzzerBeater/);assert.equal(calls[0][1].status,'SUCCEEDED');
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('holds meme generation while the existing shared provider budget is near its limit',async()=>{
 let called=false;const db={openAIBudgetStatus:async()=>({allowed:true,usage:{dailyRequests:75},limits:{dailyRequests:100}})};
 const result=await createMemeCopy({source:{sourceId:'123456',sourceAccount:'account',permalink:'https://www.instagram.com/reel/abc/'},framePaths:['/unused'],env:{OPENAI_API_KEY:'fixture'},db,canSpend:async()=>{called=true;return true;}});
 assert.equal(result.reason,'budget_unavailable');assert.equal(called,false);
});

test('daily Reels can opt into monthly headroom but keep daily reserve and hard caps',async()=>{
  const check=(usage,opt=true,daily=true,allowed=true)=>createMemeCopy({
    daily,source:{sourceId:'123456',sourceAccount:'account',permalink:'https://www.instagram.com/reel/abc/'},
    framePaths:['/unused'],env:{OPENAI_API_KEY:'fixture',REEL_MONTHLY_RESERVE_5_PERCENT:opt===null?undefined:String(opt),AUTO_POST:'true',RENDER_SERVICE_ID:'srv-da6hvmijnfac73apb6v0'},
    db:{openAIBudgetStatus:async()=>({allowed,usage,limits:{dailyRequests:350,monthlyRequests:10000,dailyUsd:2,monthlyUsd:9}})},
    canSpend:async()=>false
  });
  const current={monthlyRequests:8044,monthlyUsd:6.60};
  assert.equal((await check(current,null)).limit,'dailyReviews');
  assert.equal((await check(current,false)).limit,'monthlyRequests');
  assert.equal((await check(current,true,false)).limit,'monthlyRequests');
  assert.equal((await check(current)).limit,'dailyReviews');
  assert.equal((await check({...current,dailyRequests:263})).limit,'dailyRequests');
  assert.equal((await check({...current,monthlyUsd:8.56})).limit,'monthlyUsd');
  assert.equal((await check({...current,monthlyRequests:9500})).limit,'monthlyRequests');
  assert.equal((await check(current,true,true,false)).limit,'provider');
});
