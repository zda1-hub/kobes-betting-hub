'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { verifiedPlayOdds, sanitizeExtraction } = require('./per-play-odds');
const play = { selection: 'Victor Wembanyama 35+ PTS + REB', line: '35+', odds_american: '-106' };
test('CallingOurShot combined prices never appear on individual legs', () => {
  const source = { post_url: 'https://x.com/CallingOurShot/status/2132875835766169750' };
  assert.equal(verifiedPlayOdds(play, source), '');
  assert.equal(sanitizeExtraction({ plays: [play, { ...play, odds_american: '-140' }] }, source)
    .plays.every(row => row.odds_american === ''), true);
});
test('requires evidence matching the individual selection, line and price', () => {
  const valid = { ...play, odds_scope: 'individual', odds_evidence: `${play.selection} -106` };
  assert.equal(verifiedPlayOdds(valid), '-106');
  for (const change of [{ odds_scope: 'combined' }, { odds_evidence: 'Same Game Parlay -106' },
    { odds_evidence: 'Other player 35+ -106' }, { odds_evidence: `${play.selection} -140` }])
    assert.equal(verifiedPlayOdds({ ...valid, ...change }), '');
  assert.equal(verifiedPlayOdds(play), '');
  assert.equal(verifiedPlayOdds(play, { text: `${play.selection} -106` }), '-106');
});
