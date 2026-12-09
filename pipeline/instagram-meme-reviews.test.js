'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { qualifiedSource, sendMemeReview, decideMemeReview } = require('./instagram-meme-reviews');
const draft = { sourceId:'123456789',permalink:'https://www.instagram.com/reel/ABC123/',caption:'Verified basketball meme | 21+ | not a guarantee',scheduledAt:'2026-12-10T16:00:00Z',video:Buffer.from('test video') };
const report = {candidates:[{sourceId:draft.sourceId,permalink:draft.permalink,mediaAvailable:true,views:150000,likes:10000,comments:1000}]};
test('only a recent verified Meta source with actual video availability is reviewable', async()=>{
  assert.equal(await qualifiedSource(async()=>({rows:[{report}]}),draft.sourceId,draft.permalink),true);
  assert.equal(await qualifiedSource(async()=>({rows:[{report:{candidates:[{...report.candidates[0],views:149999}]}}]}),draft.sourceId,draft.permalink),false);
  assert.equal(await qualifiedSource(async()=>({rows:[{report:{candidates:[{...report.candidates[0],likes:9999}]}}]}),draft.sourceId,draft.permalink),false);
  assert.equal(await qualifiedSource(async()=>({rows:[{report:{candidates:[{...report.candidates[0],comments:999}]}}]}),draft.sourceId,draft.permalink),false);
  assert.equal(await qualifiedSource(async()=>({rows:[{report:{candidates:[{...report.candidates[0],mediaAvailable:false}]}}]}),draft.sourceId,draft.permalink),false);
  assert.equal(await qualifiedSource(async()=>({rows:[]}),draft.sourceId,draft.permalink),false);
});
test('approval stays disabled until the exact delivered attachment is fingerprinted and committed', async()=>{
  let claims=0,sends=0,recorded,edited; const delivered=Buffer.from('Discord delivered bytes');
  const query=async(sql,args)=>{
    if(sql.startsWith('SELECT report')) return {rows:[{report}]};
    if(sql.startsWith('INSERT INTO instagram_meme_reviews')) return {rows:++claims===1?[{source_id:draft.sourceId}]:[]};
    if(sql.includes("SET digest=$2")){recorded=args;return {rows:[{source_id:draft.sourceId}]};}
    return {rows:[]};
  };
  const channel={id:'123456789012345678',send:async payload=>{sends++;assert.deepEqual(payload.files[0].attachment,draft.video);assert.ok(payload.components[0].components.every(b=>b.disabled));return {id:'987654321098765432',attachments:new Map([['x',{name:'instagram-meme.mp4',size:delivered.length,url:'https://cdn.discordapp.com/attachments/123456789012345678/987654321098765432/instagram-meme.mp4?test=1'}]]),edit:async p=>{assert.ok(recorded);edited=p;}};}};
  const options={draft,channel,query,submittedBy:'111111111111111111',fetchImpl:async()=>new Response(delivered)};
  assert.equal((await sendMemeReview(options)).status,'pending');
  const actual=require('./instagram-meme-reviews').reviewDigest({...draft,video:delivered}).digest;
  assert.equal(recorded[1],actual);assert.ok(edited.components[0].components.every(b=>!b.disabled));assert.ok(edited.components[0].components[0].custom_id.endsWith(actual));
  assert.equal((await sendMemeReview(options)).status,'duplicate');assert.equal(sends,1);
});
test('unavailable delivered attachment never enables approval',async()=>{
  let failed=false,edited=false;const query=async(sql)=>{if(sql.startsWith('SELECT report'))return {rows:[{report}]};if(sql.startsWith('INSERT'))return {rows:[{source_id:draft.sourceId}]};if(sql.includes("SET status='failed'"))failed=true;return {rows:[]};};
  const channel={id:'123456789012345678',send:async payload=>({id:'987654321098765432',attachments:new Map(),edit:async()=>{edited=true;}})};
  await assert.rejects(()=>sendMemeReview({draft,channel,query,submittedBy:'111111111111111111'}));assert.equal(failed,true);assert.equal(edited,false);
});
test('decision is conditional on exact source, digest, channel, message and pending state', async()=>{
  let sqlSeen='',argsSeen;
  const query=async(sql,args)=>{sqlSeen=sql;argsSeen=args;return {rows:[{source_id:draft.sourceId,status:'approved'}]};};
  const result=await decideMemeReview({query,action:'approve',sourceId:draft.sourceId,digest:'0123456789abcdef',
    channelId:'123456789012345678',messageId:'987654321098765432',actorId:'111111111111111111'});
  assert.equal(result.status,'approved');assert.match(sqlSeen,/status='pending'/);assert.deepEqual(argsSeen.slice(2),[draft.sourceId,'0123456789abcdef','123456789012345678','987654321098765432']);
  assert.equal(await decideMemeReview({query:async()=>({rows:[]}),action:'approve',sourceId:draft.sourceId,digest:'0123456789abcdef',channelId:'123456789012345678',messageId:'987654321098765432',actorId:'111111111111111111'}),null);
});

test('real discord.js Message and attachment Collection commit before editing buttons',async()=>{
  const {Client,Message}=require('discord.js');const client=new Client({intents:[]});const delivered=Buffer.from('delivered bytes');const order=[];let persistedDigest;
  const channel={id:'123456789012345678',messages:{edit:async(message,payload)=>{order.push('edit');assert.ok(message instanceof Message);assert.equal(payload.components[0].components[0].disabled,false);assert.ok(payload.components[0].components[0].custom_id.endsWith(persistedDigest));return message;}}};
  client.channels.cache.set(channel.id,channel);
  const message=new Message(client,{id:'987654321098765432',channel_id:channel.id,guild_id:'111111111111111111',attachments:[{id:'987654321098765433',filename:'instagram-meme.mp4',size:delivered.length,url:'https://cdn.discordapp.com/attachments/123456789012345678/987654321098765433/instagram-meme.mp4?x=1',proxy_url:'https://media.discordapp.net/fixture'}]});
  channel.send=async payload=>{order.push('send');assert.equal(payload.components[0].components[0].disabled,true);return message;};
  const query=async(sql,args)=>{if(sql.startsWith('SELECT report'))return {rows:[{report}]};if(sql.startsWith('INSERT')){order.push('claim');return {rows:[{source_id:draft.sourceId}]};}if(sql.includes('SET digest=$2')){order.push('commit');persistedDigest=args[1];return {rows:[{source_id:draft.sourceId}]};}return {rows:[]};};
  const result=await sendMemeReview({draft,channel,query,submittedBy:'111111111111111111',fetchImpl:async()=>{order.push('fetch');return new Response(delivered);}});
  assert.equal(result.status,'pending');assert.deepEqual(order,['claim','send','fetch','commit','edit']);client.destroy();
});
