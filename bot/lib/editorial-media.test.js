const test=require('node:test'),assert=require('node:assert/strict');
const {candidate,verifyCutout}=require('./editorial-media');
const sharp=require('sharp');
const date='2025-02-04';
const row={outcome:'W',date,result_verified_source:'Verified final result: https://www.espn.com/nba/game/_/gameId/401705278',score_or_outcome:'Sample Player: 10 points'};
const game={id:'401705278',date:'2025-02-05T00:00Z',status:{type:{completed:true}}};
const athlete={athlete:{displayName:'Sample Player'},stats:['10'],didNotPlay:false};
const entry={url:'https://upload.wikimedia.org/wikipedia/commons/1/1a/Example.jpg',mime:'image/jpeg',size:400000,width:800,height:600,
 extmetadata:{ImageDescription:{value:'Sample Player shooting during a basketball game'},LicenseShortName:{value:'CC BY 2.0'}}};
function run(appearance=athlete,image=entry,competition=game,r=row){
 return candidate([r],date,{fetchImpl:async url=>Response.json(url.startsWith('https://site.api.espn.com/')?
  {header:{competitions:[competition]},boxscore:{players:[{team:{displayName:'Sample Team'},statistics:[{athletes:[appearance]}]}]}}:
  {query:{pages:{1:{title:'File:Example.jpg',index:1,imageinfo:[image]}}}})});
}
test('archive photo requires official participation and a name, sport and license match',async()=>{
 const file=await run();
 assert.equal(file.media.team,'Sample Team');assert.equal(file.media.source_url,entry.url);
 assert.match(file.credit,/commons.wikimedia.org/);
 assert.equal(await run({...athlete,didNotPlay:true}),undefined);
 assert.equal(await run(athlete,entry,{...game,date:'2025-02-06T00:00Z'}),undefined);
 assert.equal(await run(athlete,entry,game,{...row,outcome:'PENDING'}),undefined);
 assert.equal(await run(athlete,{...entry,url:'https://other.url/photo.jpg'}),undefined);
 assert.equal(await run(athlete,{...entry,extmetadata:{...entry.extmetadata,LicenseShortName:{value:'CC BY-NC 2.0'}}}),undefined);
 assert.equal(await run(athlete,{...entry,extmetadata:{...entry.extmetadata,ImageDescription:{value:'Another Player shooting during a basketball game'}}}),undefined);
});
test('cutout verifies transparent content and refuses external hosts',async()=>{
 const url='https://cdn.discordapp.com/attachments/1/2/player.png?token=signature';
 async function check(alpha,src=url){
  const image=await sharp(Buffer.from([0,0,0,alpha,255,255,255,255]),{raw:{width:2,height:1,channels:4}}).png().toBuffer();
  return verifyCutout({url:src,size:image.length},async()=>new Response(image,{headers:{'content-length':image.length}}));
 }
 assert.equal(await check(0),url);
 await assert.rejects(check(255));
 await assert.rejects(check(0,'https://example.net/player.png'));
});
