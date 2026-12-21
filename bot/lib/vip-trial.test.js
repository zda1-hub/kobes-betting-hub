const test = require('node:test');
const assert = require('node:assert/strict');
const {freeOffer,previewText,withTrial} = require('./vip-trial');
test('only free picks get a single tracked link without touching pick data',()=>{
  const original={embeds:[{description:'pick'}]};
  assert.equal(freeOffer(original,'paid','free'),original);
  assert.equal(freeOffer(original),original);
  const result=freeOffer(original,'free','free');
  assert.equal(result.embeds,original.embeds);
  assert.equal(freeOffer(result,'free','free'),result);
  const b=result.components[0].components[0];
  assert.equal(b.style,5);
  assert.match(b.url,/join\?.*utm_content=free_pick$/);
  assert.match(withTrial({},'daily_preview').components[0].components[0].url,/utm_content=daily_preview$/);
});
test('only redacted preview fields and clear renewal terms',()=>{
  const t=previewText([{selection:'SECRET',prop:'Over 4.5',stats:['Line: 3/5'],breakdown:'Line: 3/5.'}]);
  assert.match(t,/Over 4.5 · Line: 3\/5/);
  assert.doesNotMatch(t,/SECRET/);
  assert.match(previewText([]),/card required.*32\.99/);
});
