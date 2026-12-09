'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const {reviewDigest}=require('./instagram-meme-reviews');const {exactAttachment,publishTick}=require('./instagram-meme-publish');
const video=Buffer.from('actual reviewed video');const scheduledAt='2026-12-09T16:00:00.000Z';
const draft={sourceId:'123456',permalink:'https://www.instagram.com/reel/ABC/',caption:'Fixture caption',scheduledAt,video};
const row={source_id:draft.sourceId,source_permalink:draft.permalink,caption:draft.caption,scheduled_at:new Date(scheduledAt),scheduled_at_text:scheduledAt,digest:reviewDigest(draft).digest,discord_channel_id:'123456789012345678',discord_message_id:'987654321098765432'};
function clientFor(bytes=video){const msg={author:{id:'bot'},embeds:[{footer:{text:`KBH Instagram meme ${row.source_id} ${row.digest}`},description:row.caption,fields:[{value:row.source_permalink}]}],attachments:new Map([['1',{name:'instagram-meme.mp4',size:bytes.length,url:'https://cdn.discordapp.com/attachments/123456789012345678/987654321098765432/instagram-meme.mp4?test=1'}]])};return {user:{id:'bot'},channels:{fetch:async()=>({guildId:'guild',isTextBased:()=>true,messages:{fetch:async()=>msg}})}};}
const env={DISCORD_GUILD_ID:'guild',INSTAGRAM_MEME_WORKER_ORIGIN:'https://worker.example',INSTAGRAM_MEME_PUBLISH_SECRET:'secret-not-real'.repeat(3)};
test('fresh attachment must match exact approved digest before a worker can be called',async()=>{
 const prev=process.env.DISCORD_GUILD_ID;process.env.DISCORD_GUILD_ID='guild';
 try {const fetchImpl=async()=>new Response(video,{headers:{'content-length':String(video.length)}});const u=await exactAttachment({row,client:clientFor(),fetchImpl});assert.match(u,/^https:\/\/cdn\.discordapp\.com/);
 await assert.rejects(()=>exactAttachment({row,client:clientFor(Buffer.from('changed')),fetchImpl:async()=>new Response(Buffer.from('changed'))}),/approval_digest_mismatch/);
 } finally {if(prev===undefined)delete process.env.DISCORD_GUILD_ID;else process.env.DISCORD_GUILD_ID=prev;}
});
test('only approved due rows are selected and worker result becomes a publication receipt',async()=>{
 const prev=process.env.DISCORD_GUILD_ID;process.env.DISCORD_GUILD_ID='guild';const queries=[];let workerCalls=0;
 const query=async(sql,params)=>{queries.push({sql,params});if(sql.startsWith('SELECT r.*'))return {rows:[row]};if(sql.startsWith('SELECT report'))return {rows:[{report:{candidates:[{sourceId:row.source_id,permalink:row.source_permalink,mediaAvailable:true,views:150000,likes:10000,comments:1000}]}}]};return {rows:[]}};
 const fetchImpl=async(url,opts)=>{if(String(url).startsWith('https://cdn.discordapp.com'))return new Response(video);workerCalls++;assert.equal(opts.method,'POST');assert.equal(JSON.parse(opts.body).digest,row.digest);return Response.json({status:'published',mediaId:'123456789'});};
 try {assert.equal(await publishTick({query,client:clientFor(),env,fetchImpl}),'published');assert.equal(workerCalls,1);assert.ok(queries.some(q=>q.sql.includes("status='approved'")&&q.sql.includes("interval '15 minutes'")));assert.ok(queries.some(q=>q.params?.includes('123456789')));}
 finally{if(prev===undefined)delete process.env.DISCORD_GUILD_ID;else process.env.DISCORD_GUILD_ID=prev;}
});

test('publishing holds older reviews that fail any engagement threshold',async()=>{const {meetsThresholds}=require('./instagram-meme-publish');for(const c of [{views:149999,likes:10000,comments:1000},{views:150000,likes:9999,comments:1000},{views:150000,likes:10000,comments:999}]) assert.equal(await meetsThresholds(async()=>({rows:[{report:{candidates:[{sourceId:row.source_id,permalink:row.source_permalink,mediaAvailable:true,...c}]}}]}),row),false);});
