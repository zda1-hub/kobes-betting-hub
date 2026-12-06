import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { DISCORD_INVITE_URL } from '../config/discord-invite.mjs';

import {
  injectMembershipConfig,
  preparePublicSite,
  productionMembershipWorkerOrigin,
  resolveMembershipConfig,
} from './prepare-public-site.mjs';

test('production site preparation preserves the production membership origin', () => {
  assert.deepEqual(resolveMembershipConfig({}), {
    environment: 'production',
    workerOrigin: productionMembershipWorkerOrigin,
  });
});

test('staging site preparation requires a distinct HTTPS membership origin', () => {
  assert.throws(
    () => resolveMembershipConfig({ KBH_SITE_ENV: 'staging' }),
    /require KBH_MEMBERSHIP_WORKER_ORIGIN/,
  );
  assert.throws(
    () => resolveMembershipConfig({
      KBH_SITE_ENV: 'staging',
      KBH_MEMBERSHIP_WORKER_ORIGIN: productionMembershipWorkerOrigin,
    }),
    /cannot use the production membership Worker origin/,
  );
  assert.throws(
    () => resolveMembershipConfig({
      KBH_SITE_ENV: 'staging',
      KBH_MEMBERSHIP_WORKER_ORIGIN: 'http://checkout-staging.example.com',
    }),
    /valid HTTPS origin/,
  );

  assert.deepEqual(resolveMembershipConfig({
    KBH_SITE_ENV: 'staging',
    KBH_MEMBERSHIP_WORKER_ORIGIN: 'https://checkout-staging.example.com',
  }), {
    environment: 'staging',
    workerOrigin: 'https://checkout-staging.example.com',
  });
});

test('membership configuration injection replaces exactly one browser config block', () => {
  const source = '<script>window.__KBH_MEMBERSHIP_CONFIG__ = Object.freeze({"environment":"production","workerOrigin":"https://production.example"});</script>';
  const output = injectMembershipConfig(source, {
    environment: 'staging',
    workerOrigin: 'https://staging.example',
  }, 'join.html');

  assert.match(output, /"environment":"staging"/);
  assert.match(output, /"workerOrigin":"https:\/\/staging\.example"/);
  assert.doesNotMatch(output, /production\.example/);
  assert.throws(() => injectMembershipConfig('<html></html>', {}, 'join.html'), /exactly one/);
});

test('production site preparation includes every declared public asset', async () => {
  await preparePublicSite({ env: {} });
  const alias = await readFile(new URL('../.public-site/managemembership.html', import.meta.url), 'utf8');
  const source = await readFile(new URL('../.public-site/cancel.html', import.meta.url), 'utf8');
  assert.equal(alias, source);
  assert.match(alias, /https:\/\/kobesbettinghub.com\/managemembership/);
  assert.match(alias, /data-portal-login/);
  const home = await readFile(new URL('../.public-site/index.html', import.meta.url), 'utf8');
  assert.match(home, /\/consent\.js/);
  assert.match(home, /\/analytics-integrations\.js/);
  assert.match(home, /\/x-pixel\.js/);
  assert.match(await readFile(new URL('../.public-site/x-pixel.js', import.meta.url), 'utf8'), /tw-rht3t-rhuz6/);
  const privatePage = await readFile(new URL('../.public-site/admin-analytics.html', import.meta.url), 'utf8');
  assert.doesNotMatch(privatePage, /\/x-pixel\.js/);
  const warRoom = await readFile(new URL('../.public-site/admin/war-room/index.html', import.meta.url), 'utf8');
  assert.match(warRoom, /Content War Room/);
  assert.doesNotMatch(warRoom, /\/x-pixel\.js|\/analytics\.js|\/meta-pixel\.js/);
  assert.match(privatePage, /href="\/admin\/war-room"/);
  assert.doesNotMatch(home, /facebook\.com\/tr\?/);
  const redirects = await readFile(new URL('../.public-site/_redirects', import.meta.url), 'utf8');
  assert.match(redirects, /^\/cancel \/managemembership 301/m);
  assert.match(redirects, /^\/cancel\.html \/managemembership 301/m);
});

test('every built Discord link uses the shared invite', async () => {
  const root = new URL('../.public-site/', import.meta.url);
  const visit = async directory => {
    let checked = 0;
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const target = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
      if (entry.isDirectory()) { checked += await visit(target); continue; }
      if (!entry.name.endsWith('.html')) continue;
      const html = await readFile(target, 'utf8');
      assert.doesNotMatch(html, /__DISCORD_INVITE_URL__/, target.href);
      for (const [, url] of html.matchAll(/href="(https:\/\/discord\.gg\/[^"]+)"/g)) {
        assert.equal(url, DISCORD_INVITE_URL, target.href);
        checked += 1;
      }
    }
    return checked;
  };
  assert.ok(await visit(root) > 0, 'expected at least one Discord link');
});
