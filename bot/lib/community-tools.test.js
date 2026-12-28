const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {verify}=require('../community-map');
const {standings,handle,tracker,referral,react}=require('./community-tools');
const guildId='1215407647155683358';
test('ACL verifier permits organizational changes and rejects missing or changed access',()=>{
 const row={id:'1',acl:[1,2]};
 verify([row],[{...row,position:2}]);
 assert.throws(()=>verify([row],[]));
 assert.throws(()=>verify([row],[{...row,acl:[1]}]));
});
test('settled risk excludes voids, unresolved and out of range picks',()=>{
 const today='2026-12-28',row={owner:'A',date:today,units:1,odds:150,result:'W'};
 const rows=[row,{...row,odds:-200},{...row,result:'L'},{...row,result:'V'},{...row,result:'P'},{...row,result:undefined},{...row,date:'2026-12-22'}];
 assert.equal(standings(rows,today,1)[0].roi,25);
 assert.equal(standings(rows,today,7)[0].count,5);
});
test('private slip cannot be settled by another user or edited after settlement',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'kbh-tools-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 async function run(id,cmd){
   let content;
   await handle({id:'100',commandName:'track',guildId,channelId:'1587240450685796404',user:{id},isChatInputCommand:()=>true,
    deferReply:async d=>assert.equal(d.flags,64),editReply:async d=>content=d.content,
    options:{getSubcommand:()=>cmd,getString:k=>({play:'private',id:'100',result:'W'}[k]),getInteger:()=>-110,getNumber:()=>2}},{root});
   return content;
 }
 assert.match(await run('A','add'),/saved/);
 assert.match(await run('B','grade'),/no matching/);
 assert.match(await run('A','grade'),/recorded/);
 assert.match(await run('A','grade'),/no matching/);
 assert.doesNotMatch(await run('B','leaders'),/private/);
});
test('referral time gate precedes profile lookup and existing link is private',async()=>{
 const member={roles:{cache:new Set()},joinedTimestamp:Date.now()};
 const i={user:{id:'1'},guild:{members:{fetch:async()=>member}}};
 let calls=0;
 const lookup=async(sql,params)=>{calls++; assert.deepEqual(params,['1']);return{rows:[{referral_code:'KBH-1111111111',pending:2000}]}};
 assert.match(await referral(i,lookup,[]),/7 days/);
 assert.equal(calls,0);
 member.joinedTimestamp-=7*86400000;
 assert.match(await referral(i,lookup,[]),/KBH-1111111111.*\n.*\$20.00/);
 assert.match(await referral(i,async()=>null,[]),/eligibility/);
});
test('tracker uses W and L only, calendar windows and source-specific override',()=>{
 const today='2026-12-28',r={date:today,source:'A',outcome:'W',league:'NBA'};
 const result=tracker([r,{...r,outcome:'P'},{...r,outcome:'L',date:'2026-12-22'}],'A',today,{'All Time|kobewriteups':{w:300,l:2,through:today}});
 assert.match(result,/overall 1–1 .*last 5 days 1–0 .*last 30 days 1–1/);
 assert.match(result,/NBA 1–0/);
});
test('spoofed reaction panel cannot issue any role',async()=>{
 const message={guildId,channelId:'1587240436689281148',author:{id:'attacker'},client:{user:{id:'bot'}}};
 await react({message,emoji:{name:'🏀'}},{id:'member'},true);
});
