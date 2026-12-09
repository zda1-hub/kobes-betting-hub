const test=require('node:test'); const assert=require('node:assert/strict');
const {planMemeSlate,utcForPhoenix}=require('./instagram-meme-slate');
const item=(id,score,extra={})=>({sourceId:String(id),sourceAccount:'test',permalink:'https://www.instagram.com/reel/abc/',mediaAvailable:true,interactionsPerFollower:score,viewsPerFollower:2,views:160000,likes:10000,comments:1000,...extra});
test('plans ranked unique available videos into Phoenix slots without publishing',()=>{
 const result=planMemeSlate({day:'2026-12-09',candidates:[item(111111,.4),item(222222,.8),item(222222,.8),item(333333,.2),item(444444,.1,{mediaAvailable:false})],alreadyPublishedIds:['111111'],existingDailyCount:1});
 assert.deepEqual(result.selected.map(x=>x.sourceId),['222222','333333']);
 assert.equal(result.selected[0].scheduledAt,'2026-12-09T16:00:00.000Z'); assert.ok(result.selected.every(x=>x.state==='needs_edit'));
 assert.match(result.note,/No video has been edited, uploaded, or published/); assert.equal(result.missingForThree,1);
});
test('respects occupied slots and the existing four-content cap',()=>{
 const result=planMemeSlate({day:'2026-12-09',candidates:[item(111111,1),item(222222,.5)],existingDailyCount:3,occupiedSlots:['09:00']});
 assert.equal(result.selected.length,1); assert.equal(result.selected[0].localTime,'12:00');
 const full=planMemeSlate({day:'2026-12-09',candidates:[item(111111,1)],existingDailyCount:4}); assert.equal(full.selected.length,0); assert.equal(full.missingForThree,3);
 assert.equal(utcForPhoenix('2026-12-09','19:00'),'2026-12-10T02:00:00.000Z');
 assert.throws(()=>utcForPhoenix('2026-02-30','09:00'));
});
