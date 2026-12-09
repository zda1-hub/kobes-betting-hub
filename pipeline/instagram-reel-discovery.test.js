const test=require('node:test');
const assert=require('node:assert/strict');
const {parseAccounts,rankMedia,discoverAccount,scanAccounts}=require('./instagram-reel-discovery');
const now=new Date('2026-12-08T12:00:00Z');
const video=(overrides={})=>({id:'123456789',media_type:'VIDEO',media_product_type:'REELS',permalink:'https://www.instagram.com/reel/AbC123/',timestamp:'2026-12-07T00:00:00Z',like_count:10000,comments_count:1000,view_count:160000,media_url:'https://private.example/video?secret=do-not-save',...overrides});
const result=(items,after)=>({business_discovery:{followers_count:100000,media:{data:items,...(after?{paging:{next:'not-followed',cursors:{after}}}:{})}}});
test('account list preserves malformed inputs and deduplicates valid names',()=>{
 assert.deepEqual(parseAccounts('@One\n@two.two\n@bigro bstyle\n@one\n'),{valid:['One','two.two'],invalid:['@bigro bstyle']});
});
test('requires real views, engagement counts, followers, video and safe Instagram link',()=>{
 const account={username:'example',followers_count:100000}, row=rankMedia(account,video(),now.toISOString());
 assert.equal(row.interactionsPerFollower,.11); assert.equal(row.viewsPerFollower,1.6); assert.equal(row.mediaAvailable,true);
 assert.doesNotMatch(JSON.stringify(row),/private\.example|do-not-save/);
 for(const patch of [{view_count:149999},{view_count:undefined},{like_count:undefined},{like_count:9999},{comments_count:undefined},{comments_count:999},{media_type:'IMAGE'},{permalink:'https://evil.test/reel/abc'}]) assert.equal(rankMedia(account,video(patch),now.toISOString()),null);
 assert.equal(rankMedia({username:'x',followers_count:0},video(),now.toISOString()),null);
});
test('uses bearer token, paginates safely and reports source incompleteness',async()=>{
 const calls=[]; const fetchImpl=async(url,opts)=>{calls.push({url,opts}); return Response.json(result([video({id:String(123456789+calls.length)})],calls.length===1?'cursor1':'cursor2'));};
 const out=await discoverAccount({username:'example',accountId:'123456789',accessToken:'super-secret',fetchImpl,now,maxPages:2});
 assert.equal(out.status,'partial'); assert.equal(out.reason,'page_limit'); assert.equal(out.candidates.length,2);
 assert.equal(calls[0].opts.headers.Authorization,'Bearer super-secret'); assert.ok(!calls[0].url.includes('super-secret')); assert.match(decodeURIComponent(calls[1].url),/after\(cursor1\)/);
 assert.doesNotMatch(JSON.stringify(out),/super-secret|do-not-save/);
});
test('ranks by interactions per follower and does not invent missing metrics',async()=>{
 const fetchImpl=async(url)=>{const u=decodeURIComponent(url);const followers=u.includes('username(small)')?1000:100000;return Response.json({business_discovery:{followers_count:followers,media:{data:[video({id:followers===1000?'111111':'222222'}),video({id:'333333',view_count:undefined})]}}});};
 const report=await scanAccounts({text:'@large\n@small\n@bad name',accountId:'123456',accessToken:'secret',fetchImpl,now});
 assert.equal(report.candidates.length,2); assert.equal(report.candidates[0].sourceAccount,'small'); assert.deepEqual(report.invalidAccounts,['@bad name']);
 assert.doesNotMatch(JSON.stringify(report),/secret|private\.example/);
});
test('API errors do not expose provider messages or token',async()=>{
 const out=await discoverAccount({username:'example',accountId:'123456',accessToken:'secret',now,fetchImpl:async()=>Response.json({error:{code:190,message:'secret'}},{status:400})});
 assert.equal(out.status,'unavailable'); assert.equal(out.code,190); assert.doesNotMatch(JSON.stringify(out),/secret/);
});
test('an invalid credential or global rate limit stops further account requests',async()=>{
 let calls=0; const fetchImpl=async()=>{calls++;return Response.json({error:{code:190,message:'do not log'}},{status:400})};
 const report=await scanAccounts({text:'@one\n@two\n@three',accountId:'123456',accessToken:'secret',fetchImpl,now});
 assert.equal(calls,1); assert.deepEqual(report.accounts.map(a=>a.status),['unavailable','not_scanned','not_scanned']);
 assert.doesNotMatch(JSON.stringify(report),/secret|do not log/);
});
