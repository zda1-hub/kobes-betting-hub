'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { memeReviewPayload, parseMemeReviewButton } = require('./instagram-meme-review');
const draft = { sourceId: '123456', permalink: 'https://www.instagram.com/reel/ABC123/', caption: 'When the parlay hits', scheduledAt: '2026-12-09T16:00:00.000Z', video: Buffer.from('fixture video') };
test('review card binds exact video, source, caption and time to approve and deny', () => {
  const card = memeReviewPayload(draft);
  const approve = parseMemeReviewButton(card.components[0].components[0].custom_id);
  const deny = parseMemeReviewButton(card.components[0].components[1].custom_id);
  assert.equal(approve.action, 'approve'); assert.equal(deny.action, 'reject'); assert.equal(approve.digest, deny.digest);
  for (const change of [{caption:'changed'}, {video:Buffer.from('changed')}, {scheduledAt:'2026-12-09T17:00:00.000Z'}, {permalink:'https://www.instagram.com/reel/OTHER/'}]) {
    const altered = memeReviewPayload({...draft,...change});
    assert.notEqual(parseMemeReviewButton(altered.components[0].components[0].custom_id).digest, approve.digest);
  }
  assert.deepEqual(card.allowedMentions, {parse:[]});
});
test('incomplete drafts and malformed decisions fail closed', () => {
  for (const change of [{video:Buffer.alloc(0)}, {caption:''}, {permalink:'https://example.com/'}, {sourceId:'abc'}]) assert.throws(() => memeReviewPayload({...draft,...change}));
  assert.equal(parseMemeReviewButton('instagram-meme:approve:123:bad'), null);
  assert.equal(memeReviewPayload(draft, true).components[0].components.every(button => button.disabled), true);
});
