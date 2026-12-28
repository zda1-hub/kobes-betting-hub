const test=require('node:test'),assert=require('node:assert/strict');
const {funnelDrafts}=require('./member-funnel');
test('only existing referral rules recur, proposed perk stays private',()=>{
 const a=funnelDrafts('2026-12-28'),b=funnelDrafts('2026-12-29');
 assert.equal(Object.keys(b).filter(k=>!(k in a)).length,1);
 assert.ok(Object.values(a).every(d=>d.status==='PENDING_APPROVAL'));
 assert.match(a['referralProposal-v1'].review_copy,/PROPOSAL ONLY/);
 assert.match(a['referralAnnouncement-2026-12-28'].review_copy,/\$20/);
 assert.doesNotMatch(a['referralAnnouncement-2026-12-28'].review_copy,/3 new friends/);
 assert.equal(a['manychat-v1'].comments.length,3);
 assert.match(a['manychat-v1'].dm,/discord.gg\/GVG54wNR3V/);
 assert.equal(a['welcomePin-v1'].review_copy.split('\n').length,6);
 assert.doesNotMatch(a['welcomePin-v1'].review_copy,/1562152923725701141/);
});
