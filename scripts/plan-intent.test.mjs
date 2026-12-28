import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { useCanonicalPageLinks } from './prepare-public-site.mjs';

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('pricing preserves the requested plan through canonical link preparation', () => {
  const page = useCanonicalPageLinks(source('pricing.html'), 'pricing.html');
  for (const [plan, href] of [['monthly', '/join'], ['starter', '/join#starter'], ['longer', '/join#longer']]) {
    assert.ok(page.includes('href="' + href + '" data-analytics-id="pricing_compare_' + plan + '"'));
  }
});

// Run the actual direct-entry initializer without loading membership.js or contacting a service.
function join(suffix) {
  const location = new URL('https://kobesbettinghub.com/join' + suffix);
  const handlers = {};
  const offsets = [];
  const nodes = {};
  const node = (top = 0) => ({
    dataset: {}, style: {}, open: false,
    insertAdjacentHTML() {}, append() {}, prepend() {}, before() {}, setAttribute() {}, removeAttribute() {}, addEventListener() {},
    getAttribute: () => null, closest: () => null, querySelectorAll: () => [],
    querySelector: key => nodes[key] ?? null,
    getBoundingClientRect: () => ({ top, height: 64 }),
    focus(options) { assert.equal(options.preventScroll, true); document.activeElement = this; },
    click() { assert.fail('plan navigation must never click a checkout button'); },
  });
  const document = {
    ...node(), createElement: () => node(),
    body: { classList: { contains: () => false }, hasAttribute: key => key === 'data-membership-route' },
  };
  for (const key of ['main', '.scene-monthly', '.scene-tools', '.scene-status', 'img', '.site-header', '.scene-plan-toggle', '[data-longer-checkout]',
    '[data-primary-membership-checkout]', '#membership-heading', 'summary', '[data-longer-plan][aria-pressed="true"]']) {
    nodes[key] = node();
  }
  nodes['.scene-other'] = node(540);
  nodes['.scene-short-stay'] = node(900);
  vm.runInNewContext(source('membership-scene.js'), {
    document, location, history: {}, scrollY: 0, URL, URLSearchParams,
    matchMedia: () => ({ matches: true }), MutationObserver: class { observe() {} },
    window: {
      addEventListener(key, handler) { handlers[key] = handler; },
      scrollTo({ top }) { offsets.push(top); },
    },
  });
  return {
    nodes, document, offsets,
    navigate(hash) { location.hash = hash; handlers.hashchange(); },
  };
}

test('paid starter opens its terms and longer plans focus the selected toggle below the header', () => {
  const { nodes, document, offsets, navigate } = join('#starter');
  assert.equal(nodes['.scene-short-stay'].open, true);
  assert.equal(document.activeElement, nodes.summary);
  assert.deepEqual(offsets, [900 - 64 - 16]);
  navigate('#longer');
  assert.equal(document.activeElement, nodes['[data-longer-plan][aria-pressed="true"]']);
  assert.equal(offsets.at(-1), 540 - 64 - 16);
  assert.equal(join('#longer').nodes['.scene-short-stay'].open, false);
});

test('ordinary, referral, deal and checkout arrivals retain existing behavior', () => {
  for (const suffix of ['', '#unrelated', '?ref=KBH-0123456789#starter', '?deal=discord-first5#starter',
    '?checkout=success#starter', '?checkout=connected#starter', '?checkout=cancel#longer', '?session_id=ignored#starter']) {
    const { nodes, document, offsets } = join(suffix);
    assert.equal(document.activeElement, nodes['#membership-heading'], suffix);
    assert.equal(nodes['.scene-short-stay'].open, false, suffix);
    assert.deepEqual(offsets, [0], suffix);
  }
});

test('consented analytics reflects the current offer and distinguishes Back from Join', async () => {
  const events = [];
  let click;
  const control = () => ({
    dataset: {}, getAttribute: () => null, hasAttribute: () => false,
    closest(key) { return key === '[data-analytics-id]' ? this : null; },
  });
  const header = control(), plan = control();
  plan.dataset.checkout = 'six_month';
  vm.runInNewContext(source('analytics.js'), {
    window: { KBHConsent: { allowed: () => true }, addEventListener() {} },
    document: {
      referrer: '', querySelector: () => null, documentElement: { scrollHeight: 500 },
      querySelectorAll: q => q === '.header-join' ? [header] : q === '[data-checkout]' ? [plan] : [],
      addEventListener(key, fn, opts) { if (key === 'click' && opts?.capture) click = fn; },
    },
    crypto, URL, URLSearchParams, location: new URL('https://kobesbettinghub.com/'),
    localStorage: { getItem() {}, setItem() {} }, setInterval() {}, addEventListener() {},
    fetch: async (_, options) => events.push(JSON.parse(options.body)),
  });
  click({ target: header });
  click({ target: plan });
  plan.dataset.checkout = 'annual';
  click({ target: plan });
  header.hasAttribute = key => key === 'data-membership-return';
  click({ target: header });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events.filter(e => e.event_name === 'cta_click').map(e => e.target_id),
    ['home_header_join', 'join_plan_six_month', 'join_plan_annual', 'home_membership_back']);
});
