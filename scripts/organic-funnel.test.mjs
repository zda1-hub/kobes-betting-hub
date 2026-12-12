import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const read = file => readFile(new URL('../' + file, import.meta.url), 'utf8');
const guide = path => 'guides/' + path + '.html';

test('the sample, membership and pricing pages explain the options before scripts run', async () => {
  const [home, join, pricing, free] = await Promise.all(['index.html', 'join.html', 'pricing.html', 'free-pick.html'].map(read));
  for (const page of [home, join, pricing, free]) {
    assert.match(page, /2 days free, then \$32\.99\/month/);
    assert.match(page, /__DISCORD_INVITE_URL__/);
  }
  assert.match(home, /intro-discord-icon[^>]*href="__DISCORD_INVITE_URL__"/);
  assert.match(join, /href="\/free-pick"/);
  assert.match(join, /href="\/pricing"/);
  for (const plan of ['monthly', 'starter', 'longer']) assert.ok(pricing.includes('data-analytics-id="pricing_compare_' + plan + '"'));
  assert.match(join, /Cancel before the trial ends/);
  assert.match(free, /data-free-pick-gate-form hidden/);
  assert.match(free, /data-free-pick-no-pick-cta hidden/);
  assert.doesNotMatch(free, /NO PICK TODAY|EMAIL UNLOCK|No free pick posted/);
});

test('the comparison leads to an independently checkable example, line explanation and VIP terms', async () => {
  const [discord, sample, odds] = await Promise.all([
    'how-to-choose-a-sports-betting-discord', 'what-a-sports-betting-writeup-should-include',
    'how-to-read-betting-odds-and-line-movement',
  ].map(page => read(guide(page))));
  assert.match(discord, /what-a-sports-betting-writeup-should-include.html#writeup-grading/);
  assert.match(sample, /id="writeup-grading"/);
  assert.match(sample, /statsdmz\.nba\.com\/pdfs\/20261104\/20261104_PHIDET\.pdf/);
  assert.match(sample, /how-to-read-betting-odds-and-line-movement.html#line-versus-price/);
  assert.match(odds, /id="line-versus-price"/);
  for (const page of [discord, sample, odds]) {
    assert.match(page, /href="\.\.\/join\.html"/);
    assert.match(page, /<main\b[^>]*data-referral-after-content/);
  }
});

test('recent wins and recaps give distinct sourced examples before the shared feed loads', async () => {
  const [results, recap] = await Promise.all(['results.html', 'recaps.html'].map(read));
  for (const [page, game] of [[results, '0022601223'], [recap, '0022600264']]) {
    const [intro, remaining] = page.split('data-results hidden');
    assert.ok(remaining);
    assert.ok(intro.includes(game + '/box-score'));
    assert.match(intro, /wins/i);
    assert.match(intro, /losses|complete record|full record/i);
    assert.ok(intro.includes(game === '0022601223' ? 'href="free-pick.html"' : 'href="join.html"'));
  }
});
