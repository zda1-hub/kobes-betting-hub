import { DISCORD_INVITE_URL } from '../config/discord-invite.mjs';
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const { DatabaseSync } = await import('node:sqlite').catch(() => ({ DatabaseSync: null }));
const test = (name, fn) => nodeTest(name, { skip: !DatabaseSync && 'Use Node 24 for the SQLite-backed connection suite' }, fn);

const source = await fs.readFile(new URL('./bettinghub-instagram.js', import.meta.url), 'utf8');
const { handle, __test } = await import('./bettinghub-instagram.js');
const ORIGIN = 'https://instagram.test';
const secret = 'operator-fixture-key-not-real-1234567890';
const longToken = 'long-token-fixture-never-real';

// Real SQLite statements exercise atomic UPDATE/INSERT RETURNING and audit
// triggers, rather than mocking authorization decisions or SQL outcomes.
function database() {
  const sql = new DatabaseSync(':memory:');
  return {
    sql,
    prepare(query) {
      const args = [];
      const statement = {
        bind(...values) { args.push(...values); return statement; },
        async first() { return sql.prepare(query).get(...args) || null; },
        async all() { return { results: sql.prepare(query).all(...args) }; },
        async run() { return { meta: { changes: sql.prepare(query).run(...args).changes } }; },
      };
      return statement;
    },
    async batch(statements) {
      sql.exec('BEGIN');
      try { const results = []; for (const statement of statements) results.push(await statement.run()); sql.exec('COMMIT'); return results; }
      catch (error) { sql.exec('ROLLBACK'); throw error; }
    },
  };
}
function environment() {
  return {
    DB: database(), INSTAGRAM_PUBLIC_ORIGIN: ORIGIN,
    INSTAGRAM_APP_ID: '123456789', INSTAGRAM_APP_SECRET: 'app-secret-fixture-never-real',
    INSTAGRAM_OPERATOR_SECRET: secret,
    INSTAGRAM_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 12).toString('base64'),
    INSTAGRAM_API_VERSION: 'v25.0', CF_VERSION_METADATA: { id: 'local-fixture-version' },
  };
}
function request(path, { key, method = 'GET', body, cookie, origin } = {}) {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}), ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
    ...(body ? { body: new URLSearchParams(body) } : {}),
  });
}
function operatorRequest(path, method = 'POST') { return request(`/operator/instagram/${path}`, { key: secret, method }); }

test('Story eligibility uses the same Pacific operating date as Free Pick approval', () => {
  // Phoenix has moved to the next day while Los Angeles is still on November 1.
  assert.equal(__test.pacificDate(new Date('2026-11-02T07:30:00.000Z')), '2026-11-01');
  assert.equal(__test.pacificDate(new Date('2026-11-02T08:30:00.000Z')), '2026-11-02');
});
function providerMock({ username = 'thbettinghub', accountId = '98765432101234567', type = 'Business', granted = __test.SCOPES.join(','), expires = 5184000, nested = true } = {}) {
  const calls = [];
  return {
    calls,
    async fetch(url, init) {
      // Match workerd's request validation; Node fetch alone accepts this mode.
      if (init.redirect === 'error') throw new TypeError('Invalid redirect value in workerd');
      const parsed = new URL(url);
      calls.push({ url: parsed, method: init.method || 'GET', body: init.body });
      let result;
      if (parsed.hostname === 'api.instagram.com') result = { access_token: 'short-token-fixture', user_id: '111', permissions: granted };
      else if (parsed.pathname.endsWith('/me')) result = { user_id: accountId, username, account_type: type };
      else result = { access_token: longToken, expires_in: expires, token_type: 'bearer' };
      if (nested && (parsed.hostname === 'api.instagram.com' || parsed.pathname.endsWith('/me'))) result = { data: [result] };
      return Response.json(result, { headers: { 'x-fb-trace-id': 'fixture-trace' } });
    },
  };
}
async function authorization(env) {
  const inviteResponse = await handle(operatorRequest('invite'), env);
  assert.equal(inviteResponse.status, 201);
  const invite = new URL((await inviteResponse.json()).authorizeUrl).searchParams.get('invite');
  const start = await handle(request('/auth/instagram/start', { method: 'POST', body: { invite }, origin: ORIGIN }), env);
  assert.equal(start.status, 302);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const cookie = start.headers.get('set-cookie').split(';')[0];
  return { invite, start, state, cookie };
}
async function connected(env, mock = providerMock()) {
  const auth = await authorization(env);
  const result = await handle(request(`/auth/instagram/callback?code=code-fixture&state=${auth.state}`, { cookie: auth.cookie }), env, mock.fetch);
  return { ...auth, result, mock };
}

test('scheduled maintenance refreshes an expiring connection once and leaves a fresh token alone', async () => {
  const env = environment();
  const mock = providerMock();
  await connected(env, mock);
  const now = Date.now();
  env.DB.sql.prepare('UPDATE instagram_connections_v2 SET issued_at=?, expires_at=?').run(now - 40 * 86400000, now + 5 * 86400000);
  assert.deepEqual(await __test.refreshConnectionIfDue(env, mock.fetch, now), { status: 'refreshed' });
  const row = env.DB.sql.prepare('SELECT expires_at FROM instagram_connections_v2').get();
  assert.ok(row.expires_at > now + 50 * 86400000);
  const calls = mock.calls.length;
  assert.deepEqual(await __test.refreshConnectionIfDue(env, mock.fetch, now), { status: 'not_due' });
  assert.equal(mock.calls.length, calls);
});

test('scheduled maintenance never tries to refresh an already expired token', async () => {
  const env = environment();
  const mock = providerMock();
  await connected(env, mock);
  const now = Date.now();
  env.DB.sql.prepare('UPDATE instagram_connections_v2 SET expires_at=?').run(now - 1);
  const calls = mock.calls.length;
  assert.deepEqual(await __test.refreshConnectionIfDue(env, mock.fetch, now), { status: 'expired_reauthorize' });
  assert.equal(mock.calls.length, calls);
});

test('unconfigured service fails closed and never touches a provider', async () => {
  const env = environment(); delete env.INSTAGRAM_APP_SECRET;
  const never = () => { throw new Error('unexpected external call'); };
  assert.deepEqual(await (await handle(request('/health'), env, never)).json(), { service: 'bettinghub-instagram', configured: false, publishingEnabled: false, reelsEnabled: false, mode: 'connection-only', workerVersion: 'local-fixture-version' });
  assert.equal((await handle(operatorRequest('invite'), env, never)).status, 503);
  assert.equal(env.DB.sql.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'instagram_%'").get().n, 0);
});

test('all operator routes reject anonymous, queue and wrong keys before DB access', async () => {
  const env = environment(); env.DB = { prepare() { throw new Error('unauthorized storage'); }, batch() { throw new Error('unauthorized storage'); } };
  for (const key of [undefined, 'website-secret', 'x-delivery-secret', 'wrong']) {
    for (const [path, method] of [['invite', 'POST'], ['status', 'GET'], ['check', 'POST'], ['refresh', 'POST'], ['disconnect', 'POST']]) {
      assert.equal((await handle(request(`/operator/instagram/${path}`, { key, method }), env)).status, 401);
    }
  }
});

test('invitation GET is preview-safe; POST starts consent with only two scopes and browser-bound state', async () => {
  const env = environment();
  const inviteResponse = await handle(operatorRequest('invite'), env);
  const payload = await inviteResponse.json();
  const url = new URL(payload.authorizeUrl);
  for (let repeat = 0; repeat < 2; repeat++) assert.equal((await handle(request(url.pathname + url.search), env)).status, 200);
  const invite = url.searchParams.get('invite');
  assert.equal((await handle(request('/auth/instagram/start', { method: 'POST', body: { invite }, origin: 'https://attacker.test' }), env)).status, 403);
  const start = await handle(request('/auth/instagram/start', { method: 'POST', body: { invite }, origin: ORIGIN }), env);
  assert.equal(start.status, 302);
  const auth = new URL(start.headers.get('location'));
  assert.equal(auth.origin + auth.pathname, 'https://www.instagram.com/oauth/authorize');
  assert.equal(auth.searchParams.get('scope'), __test.SCOPES.join(','));
  assert.equal(auth.searchParams.get('redirect_uri'), `${ORIGIN}/auth/instagram/callback`);
  assert.equal(auth.searchParams.has('force_reauth'), false);
  assert.match(start.headers.get('set-cookie'), /Secure; HttpOnly; SameSite=Lax/);
  assert.doesNotMatch(start.headers.get('location'), /app-secret|operator-fixture/);
  assert.equal((await handle(request('/auth/instagram/start', { method: 'POST', body: { invite }, origin: ORIGIN }), env)).status, 403);
  const saved = env.DB.sql.prepare('SELECT * FROM instagram_oauth_states').get();
  assert.notEqual(saved.digest, auth.searchParams.get('state'));
});

test('correct Business account stores only encrypted token and redacted append-only audit', async () => {
  const env = environment(); const { result, mock } = await connected(env);
  assert.equal(result.status, 200);
  assert.match(await result.text(), /Connected @thbettinghub successfully/);
  assert.equal(mock.calls.length, 3);
  assert.equal(mock.calls[0].body.get('grant_type'), 'authorization_code');
  assert.equal(mock.calls[0].body.get('redirect_uri'), `${ORIGIN}/auth/instagram/callback`);
  const row = env.DB.sql.prepare('SELECT * FROM instagram_connections_v2').get();
  assert.equal(row.account_id, '98765432101234567');
  assert.equal(await __test.decrypt(row.encrypted_token, env), longToken);
  assert.doesNotMatch(row.encrypted_token, /long-token/);
  const audit = JSON.stringify(env.DB.sql.prepare('SELECT * FROM instagram_connection_audit').all());
  for (const sensitive of [secret, 'short-token-fixture', longToken, 'code-fixture', 'app-secret-fixture-never-real']) assert.equal(audit.includes(sensitive), false);
  assert.match(audit, /ACCOUNT_CONNECTED/);
  assert.match(audit, /fixture-trace/);
  assert.throws(() => env.DB.sql.exec("DELETE FROM instagram_connection_audit"), /append-only/);
  assert.throws(() => env.DB.sql.exec("UPDATE instagram_connection_audit SET outcome = 'changed'"), /append-only/);
  const status = await (await handle(operatorRequest('status', 'GET'), env)).json();
  assert.equal(status.connected, true); assert.equal(status.publishingEnabled, false);
  assert.equal(JSON.stringify(status).includes(longToken), false);
});

test('root-shaped provider responses also connect without assuming data arrays', async () => {
  assert.equal((await connected(environment(), providerMock({ nested: false }))).result.status, 200);
});

test('renamed account pins invites and public identity while preserving its stored credential', async () => {
  const env = environment();
  const invite = await (await handle(operatorRequest('invite'), env)).json();
  assert.equal(invite.target, 'thbettinghub');
  const url = new URL(invite.authorizeUrl);
  const consent = await (await handle(request(url.pathname + url.search), env)).text();
  assert.match(consent, /Authorize @thbettinghub/);
  assert.doesNotMatch(consent, /Authorize @bettinhub|or connect Kobe's Locks/);
  assert.equal((await connected(env, providerMock({ username: 'THBettingHub' }))).result.status, 200);
  assert.equal(env.DB.sql.prepare('SELECT target FROM instagram_connections_v2').get().target, 'kobebettinghub');
  assert.equal((await (await handle(operatorRequest('status', 'GET'), env)).json()).target, 'thbettinghub');
  assert.throws(() => __test.identity({ username: 'kobebettinghub', account_type: 'Business', user_id: '111' }), /USE_THBETTINGHUB/);
  assert.throws(() => env.DB.sql.exec("UPDATE instagram_connections_v2 SET target='bettinhub'"), /CHECK constraint/);
});

test('renamed account reauthorizes its existing row only when the provider account ID matches', async () => {
  const env = environment();
  assert.equal((await connected(env)).result.status, 200);
  const original = env.DB.sql.prepare('SELECT account_id, encrypted_token FROM instagram_connections_v2').get();
  assert.equal((await connected(env, providerMock({ username: 'THBETTINGHUB' }))).result.status, 200);
  const updated = env.DB.sql.prepare('SELECT account_id, encrypted_token FROM instagram_connections_v2').get();
  assert.equal(updated.account_id, original.account_id);
  assert.notEqual(updated.encrypted_token, original.encrypted_token);
  assert.equal(await __test.decrypt(updated.encrypted_token, env), longToken);
  assert.equal(env.DB.sql.prepare('SELECT count(*) AS n FROM instagram_connections_v2').get().n, 1);
  const rejected = await connected(env, providerMock({ accountId: '22222222222222222' }));
  assert.equal(rejected.result.status, 409);
  assert.equal(env.DB.sql.prepare('SELECT account_id FROM instagram_connections_v2').get().account_id, original.account_id);
});

test('scheduled Story delivery finds the connected renamed account before reading the current pick', async () => {
  const env = environment();
  env.INSTAGRAM_PUBLISHING_ENABLED = 'true';
  env.INSTAGRAM_NOT_BEFORE_DATE = '2026-09-21';
  assert.equal((await connected(env)).result.status, 200);
  let pickReads = 0;
  await assert.rejects(__test.deliverCurrentStory(env, async () => {
    pickReads += 1;
    return Response.json({ error: 'fixture pick unavailable' }, { status: 404 });
  }), /FREE_PICK_NOT_READY/);
  assert.equal(pickReads, 1);
  assert.equal(env.DB.sql.prepare('SELECT count(*) AS n FROM instagram_story_deliveries').get().n, 0);
});

test('scheduled Story failures identify the safe stage without reserving or publishing', async () => {
  const env = environment();
  env.INSTAGRAM_PUBLISHING_ENABLED = 'true';
  env.INSTAGRAM_NOT_BEFORE_DATE = '2026-09-21';
  assert.equal((await connected(env)).result.status, 200);
  await assert.rejects(__test.deliverCurrentStory(env, async () => { throw new Error('private lookup detail'); }), /FREE_PICK_LOOKUP_FAILED/);
  env.INSTAGRAM_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 13).toString('base64');
  const date = __test.pacificDate();
  await assert.rejects(__test.deliverCurrentStory(env, async () => Response.json({
    pickId: 'today-fixture', publishedDate: date,
    storyUrl: `https://bettinghub-publisher.kobedirwin.workers.dev/media/free-pick/story/${date}`,
  })), /INSTAGRAM_TOKEN_DECRYPT_FAILED/);
  assert.equal(env.DB.sql.prepare('SELECT count(*) AS n FROM instagram_story_deliveries').get().n, 0);
});

test('scheduled Story reads the current Free Pick through the publisher service binding', async () => {
  const env = environment();
  env.INSTAGRAM_PUBLISHING_ENABLED = 'true';
  assert.equal((await connected(env)).result.status, 200);
  let boundReads = 0;
  env.PUBLISHER_SERVICE = {
    async fetch(request, options) {
      boundReads += 1;
      assert.equal(new URL(request).pathname, '/api/free-pick/current');
      assert.equal(options.headers.accept, 'application/json');
      return Response.json({ error: 'fixture unavailable' }, { status: 404 });
    },
  };
  await assert.rejects(__test.deliverCurrentStory(env, async () => { throw new Error('public fetch must not run'); }), /FREE_PICK_NOT_READY/);
  assert.equal(boundReads, 1);
  assert.equal(env.DB.sql.prepare('SELECT count(*) AS n FROM instagram_story_deliveries').get().n, 0);
});

test('approved current Free Pick publishes one Reel with a short rotating caption and a separate receipt', async () => {
  const env = environment();
  env.INSTAGRAM_REELS_ENABLED = 'true';
  env.INSTAGRAM_REEL_NOT_BEFORE_DATE = __test.pacificDate();
  env.INSTAGRAM_NOT_BEFORE_DATE = '2026-09-21';
  assert.equal((await connected(env)).result.status, 200);
  const date = __test.pacificDate();
  const origin = 'https://bettinghub-publisher.kobedirwin.workers.dev';
  const caption = `Approved free pick. Join the free Discord: ${DISCORD_INVITE_URL}`;
  const pick = { pickId: 'reel-fixture-pick', publishedDate: date, reelUrl: `${origin}/media/free-pick/reel/${date}`, caption,
    details: { selection: 'Player over 5.5 rebounds', line: '5.5 rebounds', odds: '-110', breakdown: ['Recent minutes increased', 'Matchup allows rebounds', 'Player had 8 chances last game', 'Line remains 5.5'] } };
  let stage = 'IN_PROGRESS';
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body });
    if (String(url).endsWith('/api/free-pick/current')) return Response.json(pick);
    if (String(url).endsWith('/media')) {
      assert.equal(init.body.get('media_type'), 'REELS');
      assert.equal(init.body.get('video_url'), pick.reelUrl);
      assert.equal(init.body.get('caption'), __test.freePickReelCaption(0, pick.details));
      assert.match(init.body.get('caption'), /Player over 5\.5 rebounds \(-110\)/);
      assert.equal(init.body.get('share_to_feed'), 'true');
      return Response.json({ id: '123456789' });
    }
    if (String(url).includes('fields=status_code')) return Response.json({ status_code: stage });
    if (String(url).endsWith('/media_publish')) return Response.json({ id: '987654321' });
    throw new Error('unexpected endpoint');
  };
  assert.deepEqual(await __test.deliverCurrentReel(env, fetchImpl), { status: 'processing' });
  assert.equal(env.DB.sql.prepare('SELECT state FROM instagram_reel_deliveries').get().state, 'container_created');
  stage = 'FINISHED';
  assert.deepEqual(await __test.deliverCurrentReel(env, fetchImpl), { status: 'published', mediaId: '987654321' });
  assert.deepEqual(await __test.deliverCurrentReel(env, fetchImpl), { status: 'published', mediaId: '987654321' });
  assert.equal(calls.filter(call => call.url.endsWith('/media')).length, 1);
  assert.equal(calls.filter(call => call.url.endsWith('/media_publish')).length, 1);
  assert.equal(env.DB.sql.prepare('SELECT count(*) AS n FROM instagram_story_deliveries').get().n, 0);
  assert.equal(env.DB.sql.prepare('SELECT state FROM instagram_reel_deliveries').get().state, 'published');
});

test('an existing Reel receipt remains valid when its older pick lacks structured breakdown', async () => {
  const env = environment();
  env.INSTAGRAM_REELS_ENABLED = 'true';
  env.INSTAGRAM_REEL_NOT_BEFORE_DATE = '2026-11-08';
  env.INSTAGRAM_NOT_BEFORE_DATE = '2026-09-21';
  assert.equal((await connected(env)).result.status, 200);
  const date = __test.pacificDate();
  const pickId = 'legacy-reel-fixture';
  env.DB.sql.prepare("INSERT INTO instagram_reel_deliveries (pick_id, operating_date, reel_url, state, media_id, updated_at) VALUES (?, ?, ?, 'published', ?, ?)")
    .run(pickId, date, `https://bettinghub-publisher.kobedirwin.workers.dev/media/free-pick/reel/${date}`, '987654321', Date.now());
  const result = await __test.deliverCurrentReel(env, async url => {
    assert.match(String(url), /\/api\/free-pick\/current$/);
    return Response.json({ pickId, publishedDate: date,
      reelUrl: `https://bettinghub-publisher.kobedirwin.workers.dev/media/free-pick/reel/${date}`,
      caption: `Approved free pick. Free Discord: ${DISCORD_INVITE_URL}`, details: {} });
  });
  assert.deepEqual(result, { status: 'published', mediaId: '987654321' });
});

test('approved calendar Story uses existing Instagram connection and publishes once', async () => {
  const env = environment();
  env.INSTAGRAM_PUBLISHING_ENABLED = 'true';
  env.FREE_PICK_API_ORIGIN = 'https://bettinghub-publisher.kobedirwin.workers.dev';
  assert.equal((await connected(env)).result.status, 200);
  env.DB.sql.exec(`CREATE TABLE calendar_posts (id TEXT PRIMARY KEY, pacific_date TEXT NOT NULL,
    scheduled_at TEXT NOT NULL, media_key TEXT NOT NULL, x_state TEXT NOT NULL,
    ig_state TEXT NOT NULL, ig_container_id TEXT, ig_media_id TEXT, ig_attempted_at TEXT, ig_error TEXT)`);
  const id = 'cal-20261109-mon1830';
  const digest = 'a'.repeat(64);
  env.DB.sql.prepare('INSERT INTO calendar_posts (id,pacific_date,scheduled_at,media_key,x_state,ig_state) VALUES (?,?,?,?,?,?)')
    .run(id, __test.pacificDate(), new Date(Date.now() - 60000).toISOString(), `calendar/${id}-${digest}.jpg`, 'approved', 'approved');
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body });
    if (String(url).endsWith('/media')) {
      assert.equal(init.body.get('media_type'), 'STORIES');
      assert.equal(init.body.get('image_url'), `${env.FREE_PICK_API_ORIGIN}/media/calendar/${id}/${digest}.jpg`);
      return Response.json({ id: '123456789' });
    }
    if (String(url).includes('fields=status_code')) return Response.json({ status_code: 'FINISHED' });
    if (String(url).endsWith('/media_publish')) return Response.json({ id: '987654321' });
    throw new Error('unexpected endpoint');
  };
  assert.deepEqual(await __test.deliverCalendarStories(env, fetchImpl), { status: 'checked', count: 1 });
  assert.equal(env.DB.sql.prepare('SELECT ig_state FROM calendar_posts').get().ig_state, 'published');
  assert.equal(env.DB.sql.prepare('SELECT ig_media_id FROM calendar_posts').get().ig_media_id, '987654321');
  assert.deepEqual(await __test.deliverCalendarStories(env, fetchImpl), { status: 'checked', count: 0 });
  assert.equal(calls.filter(call => call.url.endsWith('/media')).length, 1);
  assert.equal(calls.filter(call => call.url.endsWith('/media_publish')).length, 1);
});

test('separately approved Free Pick result publishes one Story through the existing Instagram connection', async () => {
  const env = environment();
  env.INSTAGRAM_PUBLISHING_ENABLED = 'true';
  env.FREE_PICK_API_ORIGIN = 'https://bettinghub-publisher.kobedirwin.workers.dev';
  assert.equal((await connected(env)).result.status, 200);
  assert.deepEqual(await __test.deliverApprovedResultStories(env), { status: 'empty' });
  const pickId = '20261109-181-X', hash = 'a'.repeat(64);
  env.DB.sql.prepare(`INSERT INTO instagram_result_stories
    (pick_id,result_digest,image_key,approved_by,verified_at,source,approved_copy,created_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(pickId, 'b'.repeat(20), `free-picks/result-story/${pickId}-${hash}.jpg`,
      '1209660006383755265', new Date().toISOString(), 'https://www.nba.com/game/box-score',
      'FREE PICK RESULT: WIN\nExact wager\nFinal: 2 made threes', new Date().toISOString());
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push(String(url));
    if (String(url).endsWith('/media')) {
      assert.equal(init.body.get('media_type'), 'STORIES');
      assert.equal(init.body.get('image_url'), `${env.FREE_PICK_API_ORIGIN}/media/free-pick/result-story/${pickId}/${hash}.jpg`);
      return Response.json({ id: '123456789' });
    }
    if (String(url).includes('fields=status_code')) return Response.json({ status_code: 'FINISHED' });
    if (String(url).endsWith('/media_publish')) return Response.json({ id: '987654321' });
    throw new Error('unexpected endpoint');
  };
  assert.deepEqual(await __test.deliverApprovedResultStories(env, fetchImpl), { status: 'checked', count: 1 });
  assert.equal(env.DB.sql.prepare('SELECT state FROM instagram_result_stories').get().state, 'published');
  assert.equal(env.DB.sql.prepare('SELECT media_id FROM instagram_result_stories').get().media_id, '987654321');
  assert.deepEqual(await __test.deliverApprovedResultStories(env, fetchImpl), { status: 'empty' });
  assert.equal(calls.filter(url => url.endsWith('/media')).length, 1);
  assert.equal(calls.filter(url => url.endsWith('/media_publish')).length, 1);
});

test('calendar Story is held when four confirmed Free Pick reels used the Pacific day', async () => {
  const env = environment();
  env.INSTAGRAM_PUBLISHING_ENABLED = 'true';
  env.FREE_PICK_API_ORIGIN = 'https://bettinghub-publisher.kobedirwin.workers.dev';
  assert.equal((await connected(env)).result.status, 200);
  env.DB.sql.exec(`CREATE TABLE calendar_posts (id TEXT PRIMARY KEY, pacific_date TEXT NOT NULL,
    scheduled_at TEXT NOT NULL, media_key TEXT NOT NULL, x_state TEXT NOT NULL,
    ig_state TEXT NOT NULL, ig_container_id TEXT, ig_media_id TEXT, ig_attempted_at TEXT, ig_error TEXT)`);
  const date = __test.pacificDate();
  const id = 'cal-20261109-mon1830';
  env.DB.sql.prepare('INSERT INTO calendar_posts (id,pacific_date,scheduled_at,media_key,x_state,ig_state) VALUES (?,?,?,?,?,?)')
    .run(id, date, new Date(Date.now() - 60000).toISOString(), `calendar/${id}-${'a'.repeat(64)}.jpg`, 'approved', 'approved');
  for (let n = 0; n < 4; n += 1) env.DB.sql.prepare("INSERT INTO instagram_reel_deliveries (pick_id,operating_date,reel_url,state,updated_at) VALUES (?,?,?,'published',?)")
    .run(`cap-pick-${n}`, date, 'https://example.test/video', Date.now());
  assert.deepEqual(await __test.deliverCalendarStories(env, () => { throw new Error('provider must not run'); }), { status: 'checked', count: 1 });
  const held = env.DB.sql.prepare('SELECT ig_state,ig_error FROM calendar_posts').get();
  assert.equal(held.ig_state, 'held');
  assert.equal(held.ig_error, 'FOUR_DAILY_CONTENT_SLOTS_USED');
});

test('Reel captions rotate approved openers without claiming an ungraded win', () => {
  const pick = { selection: 'Player over 5.5 rebounds (-110)', breakdown: ['Recent minutes increased', 'Matchup allows rebounds'] };
  const first = __test.freePickReelCaption(0, pick);
  const second = __test.freePickReelCaption(1, pick);
  assert.match(first, /^She's gettin what she needs 😂/);
  assert.match(second, /^Happy wife, happy life 🤝/);
  assert.notEqual(first, second);
  assert.ok(first.includes('• Recent minutes increased\n• Matchup allows rebounds'));
  assert.ok(first.includes('Free Discord in bio.'));
  assert.ok(!first.includes('https://'));
  assert.ok(!first.includes('green slip'));
  assert.equal(__test.freePickReelCaption(9, pick), first);
});

test('wrong username, Creator account, missing grant and invalid expiration cannot install credentials', async () => {
  for (const options of [{ username: 'bettinhub' }, { username: 'kobesbettinhub' }, { type: 'Media_Creator' }, { granted: 'instagram_business_basic' }, { expires: undefined }, { expires: 0 }]) {
    const env = environment(); const mock = providerMock(options);
    // Undefined intentionally exercises a truly missing expiration field.
    if (Object.hasOwn(options, 'expires') && options.expires === undefined) {
      const original = mock.fetch; mock.fetch = async (...args) => { const res = await original(...args); const data = await res.json(); delete data.expires_in; return Response.json(data); };
    }
    const result = (await connected(env, mock)).result;
    assert.ok([403, 502].includes(result.status));
    assert.equal(env.DB.sql.prepare('SELECT count(*) AS n FROM instagram_connections_v2').get().n, 0);
    assert.equal(env.DB.sql.prepare("SELECT count(*) AS n FROM instagram_connection_audit WHERE event='ACCOUNT_CONNECTED'").get().n, 0);
  }
});

test('callback rejects expired, missing-cookie, mismatched and replayed states before provider calls', async () => {
  for (const variant of ['expired', 'missing-cookie', 'wrong-cookie', 'wrong-state']) {
    const env = environment(); const auth = await authorization(env);
    if (variant === 'expired') env.DB.sql.exec('UPDATE instagram_oauth_states SET expires_at = 0');
    const state = variant === 'wrong-state' ? 'f'.repeat(64) : auth.state;
    const cookie = variant === 'missing-cookie' ? undefined : variant === 'wrong-cookie' ? `__Host-kbh-ig-state=${'f'.repeat(64)}` : auth.cookie;
    assert.equal((await handle(request(`/auth/instagram/callback?code=fixture&state=${state}`, { cookie }), env, () => { throw new Error('should not call provider'); })).status, 403);
  }
  const env = environment(); const auth = await connected(env);
  const before = auth.mock.calls.length;
  assert.equal((await handle(request(`/auth/instagram/callback?code=fixture&state=${auth.state}`, { cookie: auth.cookie }), env, auth.mock.fetch)).status, 403);
  assert.equal(auth.mock.calls.length, before);
});

test('denied authorization is consumed and never exchanges a code', async () => {
  const env = environment(); const auth = await authorization(env); const mock = providerMock();
  assert.equal((await handle(request(`/auth/instagram/callback?error=access_denied&state=${auth.state}`, { cookie: auth.cookie }), env, mock.fetch)).status, 403);
  assert.equal(mock.calls.length, 0);
  assert.notEqual(env.DB.sql.prepare('SELECT consumed_at FROM instagram_oauth_states').get().consumed_at, null);
});

test('failed reauthorization preserves the existing verified account and token', async () => {
  const env = environment(); await connected(env);
  const before = env.DB.sql.prepare('SELECT encrypted_token FROM instagram_connections_v2').get().encrypted_token;
  assert.equal((await connected(env, providerMock({ username: 'bettinhub' }))).result.status, 403);
  assert.equal(env.DB.sql.prepare('SELECT encrypted_token FROM instagram_connections_v2').get().encrypted_token, before);
});

test('disconnect during callback prevents in-flight credential reinstallation', async () => {
  const env = environment(); const mock = providerMock(); const original = mock.fetch;
  mock.fetch = async (...args) => {
    const result = await original(...args);
    if (new URL(args[0]).pathname.endsWith('/me')) assert.equal((await handle(operatorRequest('disconnect'), env)).status, 200);
    return result;
  };
  assert.equal((await connected(env, mock)).result.status, 409);
  assert.equal(env.DB.sql.prepare('SELECT count(*) AS n FROM instagram_connections_v2').get().n, 0);
});

test('read-only account check makes only a profile GET, never publishes or refreshes', async () => {
  const env = environment(); const { mock } = await connected(env); const before = mock.calls.length;
  const checked = await handle(operatorRequest('check'), env, mock.fetch);
  assert.equal(checked.status, 200); assert.equal((await checked.json()).verified, true);
  assert.equal(mock.calls.length, before + 1); assert.equal(mock.calls.at(-1).method, 'GET');
  assert.match(mock.calls.at(-1).url.pathname, /\/me$/);
  assert.equal((await handle(request('/api/instagram/publish', { method: 'POST' }), env, mock.fetch)).status, 404);
  assert.equal((await handle(request('/operator/instagram/publish', { method: 'POST', key: secret }), env, mock.fetch)).status, 404);
});

test('account check cannot report a disconnected credential as verified', async () => {
  const env = environment(); await connected(env); const mock = providerMock(); const original = mock.fetch;
  mock.fetch = async (...args) => { const result = await original(...args); await handle(operatorRequest('disconnect'), env); return result; };
  assert.equal((await handle(operatorRequest('check'), env, mock.fetch)).status, 409);
  assert.equal(env.DB.sql.prepare("SELECT count(*) AS n FROM instagram_connection_audit WHERE event='READ_ONLY_ACCOUNT_CHECK'").get().n, 0);
});

test('refresh refuses young/expired tokens; eligible refresh persists a new expiry', async () => {
  const env = environment(); const { mock } = await connected(env);
  const youngBefore = mock.calls.length;
  assert.equal((await handle(operatorRequest('refresh'), env, mock.fetch)).status, 409);
  assert.equal(mock.calls.length, youngBefore);
  env.DB.sql.prepare('UPDATE instagram_connections_v2 SET issued_at = ?').run(Date.now() - 2 * 86400000);
  assert.equal((await handle(operatorRequest('refresh'), env, mock.fetch)).status, 200);
  assert.equal(mock.calls.at(-1).url.searchParams.get('grant_type'), 'ig_refresh_token');
  env.DB.sql.exec('UPDATE instagram_connections_v2 SET expires_at = 0');
  const before = mock.calls.length;
  assert.equal((await handle(operatorRequest('refresh'), env, mock.fetch)).status, 409);
  assert.equal(mock.calls.length, before);
});

test('provider errors, malformed or oversized replies are redacted and fail closed', async () => {
  for (const fetchImpl of [
    async () => Response.json({ error: { message: `sensitive-${longToken}` } }, { status: 400 }),
    async () => new Response('not-json-secret'),
    async () => new Response('x'.repeat(65537)),
    async () => { throw new Error(`network-secret-${longToken}`); },
  ]) {
    const env = environment(); const auth = await authorization(env);
    const result = await handle(request(`/auth/instagram/callback?code=fixture&state=${auth.state}`, { cookie: auth.cookie }), env, fetchImpl);
    assert.equal(result.status, 502); assert.equal((await result.text()).includes(longToken), false);
    assert.equal(env.DB.sql.prepare('SELECT count(*) AS n FROM instagram_connections_v2').get().n, 0);
    assert.equal(JSON.stringify(env.DB.sql.prepare('SELECT * FROM instagram_connection_audit').all()).includes(longToken), false);
  }
});

test('audit failure prevents an external provider call', async () => {
  const env = environment(); const auth = await authorization(env);
  env.DB.sql.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON instagram_connection_audit WHEN NEW.event='PROVIDER_CALL' BEGIN SELECT RAISE(ABORT,'fixture audit failure'); END");
  let calls = 0;
  const result = await handle(request(`/auth/instagram/callback?code=fixture&state=${auth.state}`, { cookie: auth.cookie }), env, () => { calls++; throw new Error('unexpected'); });
  assert.equal(result.status, 500); assert.equal(calls, 0);
});

test('expired invites, wrong origin, oversized forms and wrong methods fail closed', async () => {
  const env = environment(); const { invite } = await authorization(env);
  env.DB.sql.exec('UPDATE instagram_connect_invites SET expires_at=0, consumed_at=NULL');
  assert.equal((await handle(request(`/connect/instagram?invite=${invite}`), env)).status, 403);
  assert.equal((await handle(new Request(`https://attacker.test/connect/instagram?invite=${invite}`), env)).status, 404);
  assert.equal((await handle(request('/auth/instagram/start', { method: 'POST', origin: ORIGIN, body: { invite: 'a'.repeat(1200) } }), env)).status, 413);
  assert.equal((await handle(operatorRequest('invite', 'GET'), env)).status, 405);
});

test('encrypted credentials are random per write and cannot decrypt under another key', async () => {
  const env = environment(); const first = await __test.encrypt(longToken, env); const second = await __test.encrypt(longToken, env);
  assert.notEqual(first, second);
  await assert.rejects(() => __test.decrypt(first, { ...env, INSTAGRAM_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 13).toString('base64') }));
});

nodeTest('OAuth config disables URL-bearing logs, isolates staging, and schedules production delivery', async () => {
  const config = JSON.parse(await fs.readFile(new URL('../wrangler.instagram.jsonc', import.meta.url), 'utf8'));
  assert.equal(config.observability.logs.invocation_logs, false);
  assert.equal(config.observability.traces.enabled, false);
  assert.equal(config.compatibility_flags.includes('nodejs_compat'), true);
  assert.deepEqual(config.triggers.crons, ['*/5 * * * *']);
  assert.deepEqual(config.env.staging.triggers.crons, []);
  assert.deepEqual(config.services, [{ binding: 'PUBLISHER_SERVICE', service: 'bettinghub-publisher' }]);
  assert.deepEqual(config.env.staging.services, [{ binding: 'PUBLISHER_SERVICE', service: 'bettinghub-publisher-staging' }]);
  assert.equal(config.vars.INSTAGRAM_PUBLISHING_ENABLED, 'true');
  assert.equal(config.env.staging.vars.INSTAGRAM_PUBLISHING_ENABLED, 'false');
  assert.notEqual(config.d1_databases[0].database_id, config.env.staging.d1_databases[0].database_id);
  assert.equal(config.vars.INSTAGRAM_APP_ID, '1068122172774873');
  for (const secretName of ['INSTAGRAM_APP_SECRET', 'INSTAGRAM_OPERATOR_SECRET', 'INSTAGRAM_TOKEN_ENCRYPTION_KEY']) assert.equal(Object.hasOwn(config.vars, secretName), false);
});

nodeTest('Story delivery remains feature-gated and uses the verified Instagram publisher', () => {
  assert.match(source, /media_publish/);
  assert.match(source, /media_type: 'STORIES'/);
  assert.match(source, /INSTAGRAM_PUBLISHING_ENABLED/);
  assert.doesNotMatch(source, /FREE_PICK_X|FREE_PICK_SITE/);
});

nodeTest('Instagram launch cannot backfill a pick from before September 21', () => {
  const env = { INSTAGRAM_NOT_BEFORE_DATE: '2026-09-21' };
  assert.equal(__test.publicationDateAllowed(env, '2026-09-20'), false);
  assert.equal(__test.publicationDateAllowed(env, '2026-09-21'), true);
  assert.equal(__test.publicationDateAllowed(env, '2026-09-22'), true);
});


test('profile redirects are refused without following the location or leaking it', async () => {
  const env = environment(); await connected(env);
  let calls = 0;
  const response = await handle(operatorRequest('check'), env, async (_url, init) => {
    calls += 1;
    assert.equal(init.redirect, 'manual');
    return new Response('private provider body', { status: 302, headers: { location: 'https://untrusted.invalid/private-token' } });
  });
  assert.equal(response.status, 502);
  const text = await response.text();
  assert.match(text, /INSTAGRAM_PROVIDER_REDIRECT_REJECTED/);
  assert.doesNotMatch(text, /private|untrusted/);
  assert.equal(calls, 1);
});

test('Story creation refuses provider redirects and retains its uncertain-delivery hold', async () => {
  const env = environment(); await connected(env);
  env.INSTAGRAM_PUBLISHING_ENABLED = 'true'; env.INSTAGRAM_NOT_BEFORE_DATE = '2026-09-21';
  const date = __test.pacificDate();
  env.PUBLISHER_SERVICE = { fetch: async () => Response.json({ pickId: 'today-redirect', publishedDate: date,
    storyUrl: `https://bettinghub-publisher.kobedirwin.workers.dev/media/free-pick/story/${date}` }) };
  let calls = 0;
  await assert.rejects(__test.deliverCurrentStory(env, async (_url, init) => {
    calls += 1; assert.equal(init.redirect, 'manual');
    return new Response(null, { status: 307, headers: { location: 'https://untrusted.invalid/' } });
  }), /INSTAGRAM_PROVIDER_REDIRECT_REJECTED/);
  assert.equal(calls, 1);
  assert.equal(env.DB.sql.prepare('SELECT state FROM instagram_story_deliveries').get().state, 'held');
  assert.equal(env.DB.sql.prepare("SELECT count(*) AS n FROM instagram_connection_audit WHERE endpoint_class='story_create' AND outcome='FAILED' AND http_status=307").get().n, 1);
});


test('provider diagnostics expose only bounded numeric codes, never messages or arbitrary codes', async () => {
  for (const [code, subcode, expected] of [[190, 460, 'INSTAGRAM_PROVIDER_REJECTED_190_460'],
    [longToken, longToken, 'INSTAGRAM_PROVIDER_REJECTED'], [-1, 99999999999, 'INSTAGRAM_PROVIDER_REJECTED']]) {
    const env = environment(); await connected(env);
    const result = await handle(operatorRequest('check'), env, async () => Response.json({ error: {
      code, error_subcode: subcode, message: longToken,
    } }, { status: 400 }));
    const data = await result.json();
    assert.equal(data.error, expected);
    assert.equal(JSON.stringify(data).includes(longToken), false);
    assert.equal(JSON.stringify(env.DB.sql.prepare('SELECT * FROM instagram_connection_audit').all()).includes(longToken), false);
  }
});


test('connection form supports browser Origin checks while other replies hide referrers', async () => {
  const env = environment();
  const invite = await (await handle(operatorRequest('invite'), env)).json();
  const form = await handle(new Request(invite.authorizeUrl), env);
  assert.equal(form.headers.get('referrer-policy'), 'same-origin');
  assert.match(form.headers.get('content-security-policy'), /form-action 'self' https:\/\/www\.instagram\.com;/);
  assert.doesNotMatch(form.headers.get('content-security-policy'), /unsafe-eval|https:;|\*/);
  assert.equal((await handle(request('/health'), env)).headers.get('referrer-policy'), 'no-referrer');
  const value = new URL(invite.authorizeUrl).searchParams.get('invite');
  for (const origin of ['null', 'https://attacker.test']) {
    const rejected = await handle(request('/auth/instagram/start', { method: 'POST', origin, body: { invite: value } }), env);
    assert.equal(rejected.status, 403);
  }
  const started = await handle(request('/auth/instagram/start', { method: 'POST', origin: ORIGIN, body: { invite: value } }), env);
  assert.equal(started.status, 302);
});


test('owner-corrected account does not reuse legacy credentials', async () => {
  const env = environment();
  env.DB.sql.exec(`CREATE TABLE instagram_connections (target TEXT PRIMARY KEY, account_id TEXT, encrypted_token TEXT);
    INSERT INTO instagram_connections VALUES ('kobesbettinhub', '12345', 'legacy-token-must-not-be-read');`);
  const status = await (await handle(operatorRequest('status', 'GET'), env)).json();
  assert.equal(status.target, 'thbettinghub');
  assert.equal(status.connected, false);
  assert.equal(env.DB.sql.prepare('SELECT count(*) AS n FROM instagram_connections').get().n, 1);
  assert.equal((await connected(env)).result.status, 200);
  assert.equal(env.DB.sql.prepare('SELECT target FROM instagram_connections_v2').get().target, 'kobebettinghub');
});

test('private meme publishing requires the dedicated secret and accepts only the approved channel attachment path', async () => {
  const env=environment(); env.INSTAGRAM_REELS_ENABLED='true';
  env.INSTAGRAM_MEME_PUBLISH_SECRET='dedicated-meme-fixture-secret-1234567890';
  env.INSTAGRAM_MEME_APPROVAL_CHANNEL_ID='123456789012345678';
  await connected(env);
  const payload={sourceId:'123456789',digest:'0123456789abcdef',channelId:env.INSTAGRAM_MEME_APPROVAL_CHANNEL_ID,caption:'A caption',videoUrl:'https://cdn.discordapp.com/attachments/123456789012345678/987654321098765432/instagram-meme.mp4?signature=fixture'};
  const make=(key,body)=>new Request(`${ORIGIN}/internal/instagram/approved-meme`,{method:'POST',headers:{authorization:`Bearer ${key}`,'content-type':'application/json'},body:JSON.stringify(body)});
  let writes=0;
  const provider=async(url,init)=>{const path=new URL(url).pathname;if(init.method==='POST'){writes++;return Response.json({id:writes===1?'111111111':'222222222'});}return Response.json({status_code:'FINISHED'});};
  assert.equal((await handle(make(secret,payload),env,provider)).status,401);
  assert.equal((await handle(make(env.INSTAGRAM_MEME_PUBLISH_SECRET,{...payload,videoUrl:'https://example.com/a.mp4'}),env,provider)).status,400);
  assert.equal((await handle(make(env.INSTAGRAM_MEME_PUBLISH_SECRET,{...payload,videoUrl:'https://cdn.discordapp.com/attachments/123456789012345679/987654321098765432/instagram-meme.mp4'}),env,provider)).status,400);
  const first=await (await handle(make(env.INSTAGRAM_MEME_PUBLISH_SECRET,payload),env,provider)).json();
  assert.deepEqual(first,{status:'published',mediaId:'222222222'});
  const second=await (await handle(make(env.INSTAGRAM_MEME_PUBLISH_SECRET,payload),env,provider)).json();
  assert.deepEqual(second,first); assert.equal(writes,2);
  assert.equal((await handle(make(env.INSTAGRAM_MEME_PUBLISH_SECRET,{...payload,digest:'fedcba9876543210'}),env,provider)).status,409);
});

test('ambiguous meme publish remains held and is never retried', async () => {
  const env=environment(); env.INSTAGRAM_REELS_ENABLED='true';env.INSTAGRAM_MEME_PUBLISH_SECRET='dedicated-meme-fixture-secret-1234567890';env.INSTAGRAM_MEME_APPROVAL_CHANNEL_ID='123456789012345678';await connected(env);
  const payload={sourceId:'123456789',digest:'0123456789abcdef',channelId:env.INSTAGRAM_MEME_APPROVAL_CHANNEL_ID,caption:'A caption',videoUrl:'https://cdn.discordapp.com/attachments/123456789012345678/987654321098765432/instagram-meme.mp4?signature=fixture'};
  const req=()=>new Request(`${ORIGIN}/internal/instagram/approved-meme`,{method:'POST',headers:{authorization:`Bearer ${env.INSTAGRAM_MEME_PUBLISH_SECRET}`},body:JSON.stringify(payload)});
  let publishes=0;
  const provider=async(url,init)=>{if(init.method==='POST'&&new URL(url).pathname.endsWith('/media_publish')){publishes++;throw new Error('timeout');}if(init.method==='POST')return Response.json({id:'111111111'});return Response.json({status_code:'FINISHED'});};
  assert.equal((await (await handle(req(),env,provider)).json()).status,'held');
  assert.equal((await (await handle(req(),env,provider)).json()).status,'held');assert.equal(publishes,1);
});

test('Reel permission probe checks identity and publishing quota with GET only',async()=>{
  const env=environment();
  env.INSTAGRAM_REELS_ENABLED='true';
  env.INSTAGRAM_MEME_PUBLISH_SECRET='dedicated-meme-fixture-secret-1234567890';
  await connected(env);
  const req=key=>new Request(ORIGIN+'/internal/instagram/reel-auth',{headers:{authorization:'Bearer '+key}});
  assert.equal((await handle(req('invalid'),env,async()=>assert.fail())).status,401);
  let calls=0;
  const get=async(url,init)=>{
    assert.equal(init.method||'GET','GET');
    calls++;
    return url.includes('content_publishing_limit')?Response.json({data:[{quota_usage:1,config:{quota_total:100}}]})
      :Response.json({username:'thbettinghub',account_type:'BUSINESS',user_id:env.DB.sql.prepare('SELECT account_id FROM instagram_connections_v2').get().account_id});
  };
  assert.equal((await (await handle(req(env.INSTAGRAM_MEME_PUBLISH_SECRET),env,get)).json()).verified,true);
  assert.equal(calls,2);
});
