const { DISCORD_INVITE_URL, DISCORD_INVITE_TEXT } = require('../../config/discord-invite.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const { STORY_HEIGHT, STORY_WIDTH, escapeXml, instagramStoryFilename, renderInstagramStory, storySvg, wrapWords } = require('./instagram-story');

const packet = {
  pick_id: '20260914-NFL-001',
  analysis: {
    extraction: {
      plays: [{ selection: 'Bijan Robinson', line: 'OVER 29.5 receiving yards', odds_american: '-140' }],
    },
  },
};

test('renders an Instagram Story JPEG at the native 9:16 size', async () => {
  const jpeg = await renderInstagramStory(packet);
  const metadata = await sharp(jpeg).metadata();
  assert.equal(metadata.format, 'jpeg');
  assert.equal(metadata.width, STORY_WIDTH);
  assert.equal(metadata.height, STORY_HEIGHT);
  assert.deepEqual([...jpeg.subarray(0, 3)], [255, 216, 255]);
});

test('story copy comes only from approved terms and escapes markup', () => {
  const svg = storySvg(packet);
  assert.match(svg, /Bijan Robinson/);
  assert.match(svg, /OVER 29\.5/);
  assert.match(svg, /receiving yards \(-140\)/);
  assert.ok(svg.includes(DISCORD_INVITE_TEXT));
  assert.doesNotMatch(svg, /KOBESBETTINGHUB\.COM/);
  assert.doesNotMatch(svg, /source_claims|confidence|Twitter/);
  assert.equal(escapeXml('<pick & “line”>'), '&lt;pick &amp; “line”&gt;');
});

test('includes only concise approved supporting facts in the story breakdown', () => {
  const withEvidence = { ...packet, approval: { edited_evidence: ['The player had 8 interceptions on 597 attempts last season'] } };
  const svg = storySvg(withEvidence);
  assert.match(svg, /THE QUICK BREAKDOWN/);
  assert.match(svg, /8 interceptions on 597/);
  assert.match(svg, /attempts last season/);
});

test('wraps long story lines and creates a safe filename', () => {
  assert.ok(wrapWords('A very long approved selection that needs multiple display lines', 18).length > 1);
  assert.equal(instagramStoryFilename('NFL/001 risky'), 'kobes-betting-hub-NFL-001-risky-story.jpg');
});
