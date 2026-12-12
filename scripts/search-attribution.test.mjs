import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const analytics = await readFile(new URL('../analytics.js', import.meta.url), 'utf8');
const worker = await readFile(new URL('../cloudflare/kobes-checkout-worker.js', import.meta.url), 'utf8');
const { __test: server } = await import('data:text/javascript;base64,' + Buffer.from(worker).toString('base64'));

// Exercise the site's actual classic script with stubbed browser storage and no network.
function visit(host, { search = '', allowed = true, store = new Map(), path = '/' } = {}) {
  const events = [];
  const window = { KBHConsent: { allowed: () => allowed }, addEventListener() {} };
  vm.runInNewContext(analytics, {
    window, crypto, URL, URLSearchParams,
    location: new URL('https://kobesbettinghub.com' + path + search),
    document: { referrer: host ? 'https://' + host + '/?private=discard' : '' },
    localStorage: { getItem: key => store.get(key), setItem: (key, value) => store.set(key, value) },
    fetch: async (_, options) => { events.push(JSON.parse(options.body)); },
  });
  return events;
}

test('search and AI referrals stay distinct from X through reporting', () => {
  for (const [host, label] of [
    ['chatgpt.com', 'chatgpt'], ['chat.openai.com', 'chatgpt'],
    ['www.perplexity.ai', 'perplexity'], ['claude.ai', 'claude'],
    ['gemini.google.com', 'gemini'], ['copilot.microsoft.com', 'copilot'], ['grok.com', 'grok'],
    ['www.google.com', 'google'], ['www.google.co.uk', 'google'], ['google.ca', 'google'],
    ['bing.com', 'bing'], ['duckduckgo.com', 'duckduckgo'],
    ['search.yahoo.com', 'yahoo'], ['search.brave.com', 'brave'],
    ['t.co', 'x'], ['mobile.twitter.com', 'x'], ['x.com', 'x'],
    ['reddit.com', 'other'], ['pinterest.com', 'other'], ['examplet.co', 'other'],
    ['t.co.example.org', 'other'], ['twitter.com.example.org', 'other'],
    ['fakechatgpt.com', 'other'], ['bing.com.example.org', 'other'],
    ['google-blog.example.org', 'other'], ['notgoogle.com', 'other'],
  ]) {
    const [event] = visit(host);
    assert.equal(event.attribution.session_source, label, host);
    assert.equal(event.attribution.document_referrer, 'https://' + host + '/');
    assert.equal(server.cleanAttribution({ session_source: host }).session_source, label, host);
    const touch = server.cleanAttribution(event.attribution);
    for (const key of ['first_source', 'session_source', 'last_source']) assert.equal(touch[key], label, host);
    const report = server.websitePageViewSummary([event], [{ id: event.session_id, first_touch: touch }]);
    assert.equal(report.sources[label], 1, host);
  }
});

test('a tagged AI source persists to Join while referral and explicit campaign tags retain priority', () => {
  const store = new Map();
  const [first] = visit('', { search: '?utm_source=chatgpt.com&utm_campaign=trial', store });
  const [next] = visit('kobesbettinghub.com', { path: '/join', store });
  assert.equal(first.session_id, next.session_id);
  assert.equal(next.event_name, 'join_page_view');
  assert.equal(server.attributionSourceForSession({ first_touch: next.attribution }), 'chatgpt');
  assert.equal(server.attributionCampaignForSession({ first_touch: next.attribution }), 'trial');
  const [ad] = visit('chatgpt.com', { search: '?utm_source=google_ads&utm_medium=cpc' });
  assert.equal(ad.attribution.session_source, 'google');
  assert.equal(ad.attribution.session_medium, 'cpc');
  const [referral] = visit('bing.com', { search: '?ref=TEST&utm_source=chatgpt.com' });
  assert.equal(referral.attribution.session_source, 'referral');
});

test('untagged direct stays direct and no consent records no referral', () => {
  assert.equal(visit('')[0].attribution.session_source, 'direct');
  const store = new Map();
  assert.deepEqual(visit('chatgpt.com', { store, allowed: false }), []);
  assert.equal(store.size, 0);
});
