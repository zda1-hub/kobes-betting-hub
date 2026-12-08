import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewCompetitors,COMPETITOR_PAGES} from './war-room-competitors.js';
test('public competitor review uses only fixed pages and reports observed page terms',async()=>{
 const urls=[]; const result=await reviewCompetitors(async(url,options)=>{
  urls.push(url); assert.equal(options.method,'GET'); assert.equal(options.redirect,'error');
  return new Response('<html><script>fake monthly</script><p>Discord VIP community</p></html>',{headers:{'content-type':'text/html'}});
 });
 assert.equal(result.status,'completed'); assert.deepEqual(urls,COMPETITOR_PAGES.map(p=>p.url));
 assert.match(result.summary,/Discord, VIP, community/); assert.doesNotMatch(result.summary,/mentions .*monthly/);
 assert.match(result.summary,/not verified performance or pricing/);
});
test('unavailable competitor page blocks the review without leaking errors',async()=>{
 const result=await reviewCompetitors(async()=>{throw new Error('private error detail')});
 assert.equal(result.status,'blocked'); assert.match(result.summary,/public page unavailable/); assert.doesNotMatch(result.summary,/private error detail/);
});
