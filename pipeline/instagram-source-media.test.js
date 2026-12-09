'use strict';
const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs/promises'); const os=require('node:os'); const path=require('node:path');
const {safeMediaUrl,findSourceVideo,downloadSourceVideo}=require('./instagram-source-media');
test('source lookup only returns an exact video and does not bypass unavailable media',async()=>{
 const base={username:'valid',sourceId:'123456',accountId:'987654',token:'fixture'};
 const result=await findSourceVideo({...base,fetchImpl:async()=>Response.json({business_discovery:{media:{data:[{id:'123456',media_type:'VIDEO'}]}}})});
 assert.deepEqual(result,{status:'unavailable',reason:'download_not_available'});
 const available=await findSourceVideo({...base,fetchImpl:async()=>Response.json({business_discovery:{media:{data:[{id:'123456',media_type:'VIDEO',media_url:'https://video.cdninstagram.com/v.mp4'}]}}})});
 assert.equal(available.status,'available');
 assert.equal(safeMediaUrl('https://cdninstagram.com.evil.example/v.mp4'),null);
 assert.equal(safeMediaUrl('http://cdninstagram.com/v.mp4'),null);
});
test('download limits bytes and refuses to overwrite an existing asset',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'kbh-source-')); const out=path.join(dir,'clip.mp4');
 const fake=async()=>new Response(Buffer.from('video'),{headers:{'content-type':'video/mp4'}});
 try {assert.deepEqual(await downloadSourceVideo({url:'https://scontent.cdninstagram.com/v.mp4',destination:out,fetchImpl:fake,maxBytes:10}),{bytes:5});
 await assert.rejects(downloadSourceVideo({url:'https://scontent.cdninstagram.com/v.mp4',destination:out,fetchImpl:fake,maxBytes:10}));
 await assert.rejects(downloadSourceVideo({url:'https://scontent.cdninstagram.com/v.mp4',destination:path.join(dir,'big.mp4'),fetchImpl:fake,maxBytes:2}));
 assert.equal(await fs.readFile(out,'utf8'),'video');
 } finally {await fs.rm(dir,{recursive:true,force:true});}
});
