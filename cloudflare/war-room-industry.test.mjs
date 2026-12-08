import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewIndustry} from './war-room-industry.js';
const sample='CouchLock Sports (https://couchlocksports.com/): page text in first 256 KB mentions VIP, monthly, community; ToTheMoon Picks (https://tothemoonpicks.com/): page text in first 256 KB mentions Discord, VIP, community; Public-page sample only; mentions are not verified performance or pricing.';
const dbFor=row=>({prepare(){return {bind(){return this},async first(){return row}}}});
test('compares only overlapping terms from a recent recorded peer review',async()=>{
 const result=await reviewIndustry(dbFor({status:'completed',summary:sample,finishedAt:'2026-12-08T20:00:00Z'}),new Date('2026-12-08T21:00:00Z'));
 assert.equal(result.status,'completed'); assert.match(result.summary,/both pages mention VIP, community/);
 assert.match(result.summary,/not audience demand, ad performance, or partnership interest/);
});
test('does not use stale, blocked or incomplete peer evidence',async()=>{
 for(const row of [{status:'blocked',summary:sample,finishedAt:'2026-12-08T20:00:00Z'},{status:'completed',summary:sample,finishedAt:'2026-12-06T20:00:00Z'},{status:'completed',summary:'missing',finishedAt:'2026-12-08T20:00:00Z'}])
  assert.equal((await reviewIndustry(dbFor(row),new Date('2026-12-08T21:00:00Z'))).status,'blocked');
});
