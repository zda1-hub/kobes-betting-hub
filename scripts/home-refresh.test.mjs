import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import staging from '../cloudflare/site-staging.mjs';

const source = file => readFile(new URL('../' + file, import.meta.url), 'utf8');

test('home presents one visible heading, the existing join route and the full trial terms', async () => {
  const home = await source('index.html');
  assert.equal(home.match(/<h1\b/g)?.length, 1);
  assert.match(home, /<h1>Sports betting picks, explained <span>on Discord\.<\/span><\/h1>/);
  assert.match(home, /class="vip-line" href="join.html"/);
  assert.match(home, /class="hero-offer">2 days free, then \$32\.99\/month until canceled</);
  const previews = [...home.matchAll(/<img [^>]*src="([^"]+-preview\.webp)"[^>]*>/g)];
  assert.equal(new Set(previews.map(match => match[1])).size, 4);
  for (const [markup, file] of previews) {
    assert.match(markup, /width="212" height="459"/);
    assert.match(markup, /loading="lazy"/);
    assert.ok((await readFile(new URL('../' + file, import.meta.url))).length > 0);
  }
  assert.doesNotMatch(home, /app-slip-[\w-]+\.png/);
});

test('noindex is host-specific to the two alternate workers.dev hosts', async () => {
  const headers = (await source('_headers')).split('\n').filter(s => s && !s.startsWith('#'));
  assert.deepEqual(headers, ['-staging',''].flatMap(suffix =>
    ['https://kobes-betting-hub' + suffix + '.kobedirwin.workers.dev/*', '  X-Robots-Tag: noindex']));
});

test('static deployment cannot read checkout artifacts from the other environment', async () => {
  const config = JSON.parse(await source('wrangler.site.jsonc'));
  assert.equal(config.assets.directory, './.public-site');
  assert.equal(config.env.staging.assets.directory, './.public-site-staging');
  assert.equal(config.main, 'cloudflare/free-pick-archive.mjs');
  assert.deepEqual(config.assets.run_worker_first, ['/free-pick-archive','/free-pick-archive/*','/free-pick-sitemap.xml']);
  assert.deepEqual(config.d1_databases.map(d=>d.binding), ['PICK_HISTORY']);
  assert.equal(config.env.staging.d1_databases, undefined);
  assert.doesNotMatch(await source(config.main), /staging|checkout|SUPABASE|STRIPE/i);
  assert.equal(config.env.staging.main, 'cloudflare/site-staging.mjs');
});

test('staging can only forward credential-free public reads', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([url, init]);
    return Response.json({ok:true});
  });
  const request = (path, method='GET') => new Request('https://example.test/preview-api/' + path + '?omit=1', {method, headers:{'X-Private-Test':'omit'}});
  for (const path of ['results', 'free-pick/gate', 'free-pick/current']) {
    const res = await staging.fetch(request(path));
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    assert.equal(res.status, 200);
    assert.equal(calls.at(-1)[0], 'https://bettinghub-publisher.kobedirwin.workers.dev/api/' + path);
    assert.equal(calls.at(-1)[1].headers, undefined);
  }
  assert.equal((await staging.fetch(request('free-pick/unlock','POST'))).status,405);
  assert.equal((await staging.fetch(request('results','PUT'))).status,405);
  assert.equal((await staging.fetch(request('admin'))).status,404);
  assert.equal(calls.length,3);
});
