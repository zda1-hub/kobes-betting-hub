import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { useCanonicalPageLinks } from './prepare-public-site.mjs';

const site = 'https://kobesbettinghub.com';
const sitemap = await readFile(new URL('../sitemap.xml', import.meta.url), 'utf8');

const pages = new Map([
  ['/', 'index.html'],
  ['/about', 'about.html'],
  ['/pricing', 'pricing.html'],
  ['/contact', 'contact.html'],
  ['/terms', 'terms.html'],
  ['/privacy', 'privacy.html'],
  ['/join', 'join.html'],
  ['/exclusives', 'exclusives.html'],
  ['/free-pick', 'free-pick.html'],
  ['/recaps', 'recaps.html'],
  ['/results', 'results.html'],
  ['/proof', 'proof.html'],
  ['/approach', 'approach.html'],
  ['/refer', 'refer.html'],
  ['/truck', 'truck.html'],
  ['/faq', 'faq.html'],
  ['/guides', 'guides/index.html'],
  ['/guides/how-to-choose-a-sports-betting-discord', 'guides/how-to-choose-a-sports-betting-discord.html'],
  ['/guides/how-to-read-betting-odds-and-line-movement', 'guides/how-to-read-betting-odds-and-line-movement.html'],
  ['/guides/bankroll-management-for-sports-betting', 'guides/bankroll-management-for-sports-betting.html'],
  ['/guides/what-a-sports-betting-writeup-should-include', 'guides/what-a-sports-betting-writeup-should-include.html'],
  ['/support', 'support.html'],
  ['/responsible-gambling', 'responsible-gambling.html'],
  ['/education/mean-versus-median', 'education/mean-versus-median.html'],
  ['/education/per-game-versus-per-minute', 'education/per-game-versus-per-minute.html']
]);

test('sitemap contains only final public URLs with matching canonicals', async () => {
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.deepEqual(urls, [...pages.keys()].map((route) => `${site}${route}`));
  for (const [route, file] of pages) {
    const html = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.ok(html.includes(`<link rel="canonical" href="${site}${route}"`), `${file} canonical URL`);
    assert.doesNotMatch(html, /<meta[^>]+name=["']robots["'][^>]+noindex/i);
  }
});

test('public links use final URLs and keep fragments', () => {
  assert.equal(
    useCanonicalPageLinks('<a href="../join.html#offer">Join</a><a href="../guides/index.html">Guides</a>', 'guides/index.html'),
    '<a href="/join#offer">Join</a><a href="/guides">Guides</a>'
  );
  assert.equal(useCanonicalPageLinks('<a href="cancel.html">Manage</a>', 'index.html'), '<a href="/managemembership">Manage</a>');
  assert.equal(useCanonicalPageLinks('<a href="https://other.example/join.html">External</a>', 'index.html'), '<a href="https://other.example/join.html">External</a>');
});

test('the truck page is discoverable from the referral page', async () => {
  const refer = await readFile(new URL('../refer.html', import.meta.url), 'utf8');
  assert.match(refer, /href="truck\.html"/);
});

test('retired arbitrage alerts are not promoted or indexed', async () => {
  const [hub, archivedGuide, welcome] = await Promise.all([
    readFile(new URL('../guides/index.html', import.meta.url), 'utf8'),
    readFile(new URL('../guides/sports-betting-arbitrage-explained.html', import.meta.url), 'utf8'),
    readFile(new URL('../welcome.html', import.meta.url), 'utf8')
  ]);
  assert.doesNotMatch(hub, /sports-betting-arbitrage-explained/);
  assert.doesNotMatch(sitemap, /sports-betting-arbitrage-explained/);
  assert.match(archivedGuide, /name="robots" content="noindex,follow"/);
  assert.match(archivedGuide, /KBH no longer offers arbitrage alerts/);
  assert.doesNotMatch(archivedGuide, /How Hub alerts reach members/);
  assert.doesNotMatch(welcome, />Arbitrage<\/a>/);
});
