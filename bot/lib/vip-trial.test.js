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

test('KBH pick gives chat and referral paths without rewriting the play or adding another message',()=>{
  const free='1539061878062583848';
  const original={embeds:[{description:'original play'}],allowedMentions:{parse:[]}};
  const offer=freeOffer(original,free,free);
  assert.equal(offer.embeds,original.embeds);
  assert.equal(offer.allowedMentions,original.allowedMentions);
  assert.equal(freeOffer(offer,free,free),offer);
  const [trial,chat,refer]=offer.components[0].components;
  assert.match(trial.url,/utm_content=free_pick$/);
  assert.match(chat.url,/1215407647155683358\/1276995106779693088$/);
  assert.equal(new URL(refer.url).pathname,'/refer');
  assert.equal(new URL(refer.url).searchParams.get('utm_content'),'free_pick_referral');
  assert.equal(freeOffer(original,'vip',free),original);
  assert.equal(freeOffer(original,'other','other').components[0].components.length,1);
});
test('welcome routes to the real free channel with trial terms, no ping and no stale record',()=>{
  const pin=require('./vip-trial').welcomePin();
  assert.deepEqual(pin.allowedMentions.parse,[]);
  assert.doesNotMatch(pin.content,/truck|26-17|every day|@everyone/i);
  assert.match(pin.content,/card required.*32\.99\/month.*cancel/);
  assert.match(pin.content,/trials don’t count/);
  const links=pin.components.flatMap(r=>r.components.map(b=>b.url));
  assert.match(links[0],/1539061878062583848$/);
  assert.match(links[2],/utm_content=welcome_pin$/);
  assert.match(links[3],/utm_content=welcome_referral$/);
});
