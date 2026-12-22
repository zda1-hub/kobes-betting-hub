import { DISCORD_INVITE_URL } from '../config/discord-invite.mjs';
import { timingSafeEqual } from 'node:crypto';

const TARGET = 'thbettinghub';
// Instagram renamed the same account. Keep the existing D1 key and AES-GCM
// associated data so its encrypted connection remains readable; the pinned
// provider account ID still prevents connecting a different account.
const STORAGE_TARGET = 'kobebettinghub';
const SCOPES = ['instagram_business_basic', 'instagram_business_content_publish'];
const CALLBACK = '/auth/instagram/callback';
const COOKIE = '__Host-kbh-ig-state';
const MAX_JSON_BYTES = 65536;
const encoder = new TextEncoder();
const FREE_DISCORD_INVITE = DISCORD_INVITE_URL;
const REEL_OPENERS = Object.freeze([
  "She's gettin what she needs 😂",
  'Happy wife, happy life 🤝',
  'Just doing my part 🫡',
  'Whatever makes her happy ❤️',
  'She knows I got her 😂',
  'Gotta keep her happy somehow',
  'She asked, I delivered.',
  'Taking care of business, babe 😂',
  'Anything for her ❤',
]);

function freePickReelCaption(index, pick) {
  // This Reel is published before the game is final. The suggested "green
  // slip" line would imply a verified win, so it is ineligible here.
  const opener = REEL_OPENERS[index % REEL_OPENERS.length];
  const breakdown = pick?.breakdown;
  if (!Array.isArray(breakdown) || !breakdown.length || breakdown.some(claim => typeof claim !== 'string' || !claim.trim()))
    throw new SafeError('FREE_PICK_BREAKDOWN_MISSING', 409);
  const wager = `${pick.selection}${pick.line && !pick.selection.includes(pick.line) ? ` ${pick.line}` : ''}${pick.odds ? ` (${pick.odds})` : ''}`;
  const caption = `${opener}\nFollow for free picks.\n\n${wager}\n\nWhy:\n${breakdown.map(claim => `• ${claim.trim()}`).join('\n')}\n\nFree Discord in bio.`;
  if (caption.length > 2200) throw new SafeError('FREE_PICK_BREAKDOWN_TOO_LONG', 409);
  return caption;
}

class SafeError extends Error {
  constructor(code, status = 400) { super(code); this.status = status; }
}

function providerRejection(data) {
  // Only bounded numeric Meta codes may enter diagnostics, never raw messages.
  const code = data?.error?.code;
  const subcode = data?.error?.error_subcode;
  const valid = value => Number.isSafeInteger(value) && value >= 0 && value <= 10000000;
  return new SafeError('INSTAGRAM_PROVIDER_REJECTED'
    + (valid(code) ? `_${code}` : '')
    + (valid(code) && valid(subcode) ? `_${subcode}` : ''), 502);
}

function response(body, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: {
      'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      ...extra,
    },
  });
}
function json(value, status = 200) {
  return response(JSON.stringify(value), status, { 'content-type': 'application/json' });
}
function page(message, { invite, status = 200, cookie } = {}) {
  const form = invite ? `<form method="post" action="/auth/instagram/start"><input type="hidden" name="invite" value="${invite}"><button>Authorize @${TARGET}</button></form>` : '';
  return response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Instagram connection · Kobe's Betting Hub</title><style>body{margin:0;background:#090909;color:#f4f0e8;font:18px/1.6 system-ui}main{max-width:620px;margin:10vh auto;padding:32px}h1{line-height:1.1}span{color:#ff6a00}button{background:#ff6a00;color:#090909;border:0;padding:18px 24px;font:700 18px system-ui;cursor:pointer}p{overflow-wrap:anywhere}</style><main><h1>Kobe's <span>Betting Hub</span></h1><h2>Instagram account connection</h2><p>${message}</p>${form}<p>This connection is limited to @${TARGET}. Story publishing is controlled separately; connecting does not publish a Story or send messages.</p></main></html>`, status, {
    'content-type': 'text/html; charset=utf-8',
    // A form POST under no-referrer sends Origin: null in real browsers.
    // Keep the same-origin check and suppress referrers to external sites.
    ...(invite ? {
      'referrer-policy': 'same-origin',
      // Chromium applies form-action to the redirect after the local POST.
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://www.instagram.com; frame-ancestors 'none'; base-uri 'none'",
    } : {}), ...(cookie ? { 'set-cookie': cookie } : {}),
  });
}
function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
}
async function hash(value) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))), byte => byte.toString(16).padStart(2, '0')).join('');
}
async function equal(a, b) {
  const [left, right] = await Promise.all([crypto.subtle.digest('SHA-256', encoder.encode(a)), crypto.subtle.digest('SHA-256', encoder.encode(b))]);
  return timingSafeEqual(new Uint8Array(left), new Uint8Array(right));
}
function origin(env) {
  try {
    const url = new URL(env.INSTAGRAM_PUBLIC_ORIGIN);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error();
    return url.origin;
  } catch { throw new SafeError('INSTAGRAM_ORIGIN_NOT_CONFIGURED', 503); }
}
function configured(env) {
  try {
    origin(env);
    return Boolean(env.DB && /^\d+$/.test(env.INSTAGRAM_APP_ID || '') &&
      env.INSTAGRAM_APP_SECRET && env.INSTAGRAM_OPERATOR_SECRET?.length >= 32 &&
      /^[A-Za-z0-9+/]{43}=$/.test(env.INSTAGRAM_TOKEN_ENCRYPTION_KEY || '') &&
      /^v\d+\.0$/.test(env.INSTAGRAM_API_VERSION || ''));
  } catch { return false; }
}
async function operator(request, env) {
  const supplied = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1] || '';
  return Boolean(env.INSTAGRAM_OPERATOR_SECRET?.length >= 32 && supplied && await equal(supplied, env.INSTAGRAM_OPERATOR_SECRET));
}
function browserCookie(request) {
  return request.headers.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || '';
}
function cookie(value, age = 600) {
  return `${COOKIE}=${value}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Lax`;
}

// The storage target is a stable key, not the public username. A rename does
// not move a credential to another account: the provider user ID stays pinned.
async function schema(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS instagram_connect_invites (digest TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, consumed_at INTEGER)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS instagram_oauth_states (digest TEXT PRIMARY KEY, browser_digest TEXT NOT NULL, expires_at INTEGER NOT NULL, consumed_at INTEGER)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS instagram_connections_v2 (target TEXT PRIMARY KEY CHECK (target = '${STORAGE_TARGET}'), account_id TEXT NOT NULL, encrypted_token TEXT NOT NULL, granted_scopes TEXT NOT NULL, issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, checked_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS instagram_story_deliveries (pick_id TEXT PRIMARY KEY, operating_date TEXT NOT NULL, story_url TEXT NOT NULL, state TEXT NOT NULL, container_id TEXT, media_id TEXT, attempted_at INTEGER, published_at INTEGER, last_error TEXT, updated_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS instagram_story_date ON instagram_story_deliveries(operating_date)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS instagram_reel_deliveries (pick_id TEXT PRIMARY KEY, operating_date TEXT NOT NULL, reel_url TEXT NOT NULL, state TEXT NOT NULL, container_id TEXT, media_id TEXT, attempted_at INTEGER, published_at INTEGER, last_error TEXT, updated_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS instagram_meme_deliveries (source_id TEXT PRIMARY KEY, digest TEXT NOT NULL, state TEXT NOT NULL, container_id TEXT, media_id TEXT, last_error TEXT, updated_at INTEGER NOT NULL)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS instagram_connection_audit (id TEXT PRIMARY KEY, operation_id TEXT NOT NULL, occurred_at INTEGER NOT NULL, event TEXT NOT NULL, endpoint_class TEXT, method TEXT, outcome TEXT NOT NULL, http_status INTEGER, latency_ms INTEGER, provider_request_id TEXT, response_shape_sha256 TEXT, worker_version TEXT)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS instagram_audit_operation ON instagram_connection_audit(operation_id, occurred_at)`),
    env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS instagram_audit_no_update BEFORE UPDATE ON instagram_connection_audit BEGIN SELECT RAISE(ABORT, 'instagram audit is append-only'); END`),
    env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS instagram_audit_no_delete BEFORE DELETE ON instagram_connection_audit BEGIN SELECT RAISE(ABORT, 'instagram audit is append-only'); END`),
  ]);
}
function auditStatement(env, operation, event, outcome, details = {}) {
  return env.DB.prepare(`INSERT INTO instagram_connection_audit (id, operation_id, occurred_at, event, endpoint_class, method, outcome, http_status, latency_ms, provider_request_id, response_shape_sha256, worker_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
    crypto.randomUUID(), operation, Date.now(), event, details.endpoint || null,
    details.method || null, outcome, details.status ?? null, details.latency ?? null,
    details.requestId || null, details.shapeHash || null, env.CF_VERSION_METADATA?.id || null,
  );
}
async function audit(env, operation, event, outcome, details) {
  await auditStatement(env, operation, event, outcome, details).run();
}
function shape(value, depth = 0) {
  if (depth > 6) return '<depth-limit>';
  if (value === null) return null;
  if (Array.isArray(value)) return value.slice(0, 10).map(item => shape(item, depth + 1));
  if (typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().slice(0, 50).map(key => [key, shape(value[key], depth + 1)]));
  return `<${typeof value}>`;
}
async function readJson(body) {
  if (!body) throw new SafeError('PROVIDER_INVALID_RESPONSE', 502);
  const reader = body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > MAX_JSON_BYTES) throw new SafeError('PROVIDER_RESPONSE_TOO_LARGE', 502);
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof SafeError) throw error;
    throw new SafeError('PROVIDER_INVALID_RESPONSE', 502);
  } finally { reader.releaseLock(); }
}
async function rejectProviderRedirect(response) {
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => {});
    throw new SafeError('INSTAGRAM_PROVIDER_REDIRECT_REJECTED', 502);
  }
}
async function provider(env, operation, endpoint, init = {}, fetchImpl = fetch) {
  // Only controlled endpoint labels and value-free JSON shapes enter the ledger.
  const method = init.method || 'GET';
  const started = Date.now();
  await audit(env, operation, 'PROVIDER_CALL', 'ATTEMPTED', { endpoint, method });
  let result, data;
  try {
    result = await fetchImpl(endpointUrl(endpoint, env, init.token), {
      ...init, token: undefined, redirect: 'manual', signal: AbortSignal.timeout(10000),
    });
    await rejectProviderRedirect(result);
    data = await readJson(result.body);
  } catch (error) {
    await audit(env, operation, 'PROVIDER_CALL', 'FAILED', { endpoint, method, status: result?.status, latency: Date.now() - started });
    throw error instanceof SafeError ? error : new SafeError('INSTAGRAM_PROVIDER_UNAVAILABLE', 502);
  }
  const succeeded = result.ok && data && typeof data === 'object' && !data.error && !data.error_type;
  await audit(env, operation, 'PROVIDER_CALL', succeeded ? 'SUCCEEDED' : 'HTTP_ERROR', {
    endpoint, method, status: result.status, latency: Date.now() - started,
    requestId: result.headers.get('x-fb-trace-id'), shapeHash: await hash(JSON.stringify(shape(data))),
  });
  if (!succeeded) throw providerRejection(data);
  return data;
}
function endpointUrl(endpoint, env, token) {
  if (endpoint === 'code_exchange') return 'https://api.instagram.com/oauth/access_token';
  if (endpoint === 'profile') {
    const url = new URL(`https://graph.instagram.com/${env.INSTAGRAM_API_VERSION}/me`);
    url.searchParams.set('fields', 'user_id,username,account_type');
    url.searchParams.set('access_token', token);
    return url.toString();
  }
  if (endpoint.startsWith('container_status:')) {
    const id = endpoint.slice('container_status:'.length);
    if (!/^\d+$/.test(id)) throw new SafeError('INSTAGRAM_CONTAINER_ID_INVALID', 500);
    const url = new URL(`https://graph.instagram.com/${env.INSTAGRAM_API_VERSION}/${id}`);
    url.searchParams.set('fields', 'status_code');
    url.searchParams.set('access_token', token);
    return url.toString();
  }
  const url = new URL(`https://graph.instagram.com/${endpoint === 'long_token_exchange' ? 'access_token' : 'refresh_access_token'}`);
  url.searchParams.set('grant_type', endpoint === 'long_token_exchange' ? 'ig_exchange_token' : 'ig_refresh_token');
  url.searchParams.set('access_token', token);
  if (endpoint === 'long_token_exchange') url.searchParams.set('client_secret', env.INSTAGRAM_APP_SECRET);
  return url.toString();
}

function pacificDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

function publishingEnabled(env) {
  return String(env.INSTAGRAM_PUBLISHING_ENABLED || '').toLowerCase() === 'true';
}

function reelsEnabled(env) {
  return String(env.INSTAGRAM_REELS_ENABLED || '').toLowerCase() === 'true';
}

function publicationDateAllowed(env, operatingDate) {
  const notBefore = String(env.INSTAGRAM_NOT_BEFORE_DATE || '9999-12-31');
  return /^\d{4}-\d{2}-\d{2}$/.test(notBefore) && operatingDate >= notBefore;
}

async function providerPost(env, operation, endpoint, fields, fetchImpl = fetch) {
  const started = Date.now();
  await audit(env, operation, 'PROVIDER_CALL', 'ATTEMPTED', { endpoint, method: 'POST' });
  let result;
  let recorded = false;
  try {
    const url = endpoint.endsWith('_create')
      ? `https://graph.instagram.com/${env.INSTAGRAM_API_VERSION}/${fields.accountId}/media`
      : `https://graph.instagram.com/${env.INSTAGRAM_API_VERSION}/${fields.accountId}/media_publish`;
    const body = new URLSearchParams(endpoint === 'story_create'
      ? { image_url: fields.mediaUrl, media_type: 'STORIES', access_token: fields.token }
      : endpoint === 'reel_create'
        ? { video_url: fields.mediaUrl, media_type: 'REELS', caption: fields.caption, share_to_feed: 'true', access_token: fields.token }
        : { creation_id: fields.containerId, access_token: fields.token });
    result = await fetchImpl(url, { method: 'POST', body, redirect: 'manual', signal: AbortSignal.timeout(fields.memePublish === true ? 60000 : 15000) });
    await rejectProviderRedirect(result);
    const data = await readJson(result.body);
    const succeeded = result.ok && /^\d+$/.test(String(data?.id || '')) && !data.error;
    await audit(env, operation, 'PROVIDER_CALL', succeeded ? 'SUCCEEDED' : 'HTTP_ERROR', {
      endpoint, method: 'POST', status: result.status, latency: Date.now() - started,
      requestId: result.headers.get('x-fb-trace-id'), shapeHash: await hash(JSON.stringify(shape(data))),
    });
    recorded = true;
    if (!succeeded) throw providerRejection(data);
    return String(data.id);
  } catch (error) {
    if (!recorded) await audit(env, operation, 'PROVIDER_CALL', 'FAILED', { endpoint, method: 'POST', status: result?.status, latency: Date.now() - started });
    throw error instanceof SafeError ? error : new SafeError('INSTAGRAM_PROVIDER_UNAVAILABLE', 502);
  }
}

async function currentFreePick(env, fetchImpl = fetch, kind = 'story') {
  const origin = String(env.FREE_PICK_API_ORIGIN || 'https://bettinghub-publisher.kobedirwin.workers.dev').replace(/\/$/, '');
  const currentUrl = `${origin}/api/free-pick/current`;
  let response;
  if (env.PUBLISHER_SERVICE) {
    try { response = await env.PUBLISHER_SERVICE.fetch(currentUrl, { headers: { accept: 'application/json' } }); }
    catch { throw new SafeError('FREE_PICK_BINDING_FAILED', 502); }
  } else {
    try { response = await fetchImpl(currentUrl, { headers: { accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(10000) }); }
    catch { throw new SafeError('FREE_PICK_LOOKUP_FAILED', 502); }
  }
  if (!response.ok) throw new SafeError('FREE_PICK_NOT_READY', 409);
  let data;
  try { data = await readJson(response.body); }
  catch { throw new SafeError('FREE_PICK_RESPONSE_INVALID', 502); }
  const pickId = String(data?.pickId || '');
  const operatingDate = String(data?.publishedDate || '');
  const mediaUrl = String(kind === 'story' ? data?.storyUrl || '' : data?.reelUrl || '');
  const caption = String(data?.caption || '');
  if (!/^[A-Za-z0-9_-]{4,160}$/.test(pickId) || !/^\d{4}-\d{2}-\d{2}$/.test(operatingDate) || mediaUrl !== `${origin}/media/free-pick/${kind}/${operatingDate}`) throw new SafeError(`FREE_PICK_${kind.toUpperCase()}_INVALID`, 409);
  if (kind === 'reel' && (!caption.includes(FREE_DISCORD_INVITE) || caption.length > 2200)) throw new SafeError('FREE_PICK_REEL_CAPTION_INVALID', 409);
  if (operatingDate !== pacificDate()) throw new SafeError('FREE_PICK_NOT_TODAY', 409);
  const breakdown = data?.details?.breakdown;
  const selection = String(data?.details?.selection || '');
  const line = String(data?.details?.line || '');
  const odds = String(data?.details?.odds || '');
  return { pickId, operatingDate, mediaUrl, caption, breakdown, selection, line, odds };
}

async function deliverCurrentMedia(env, fetchImpl = fetch, kind = 'story') {
  if (!configured(env) || !(kind === 'story' ? publishingEnabled(env) : reelsEnabled(env))) return { status: 'disabled' };
  const table = kind === 'story' ? 'instagram_story_deliveries' : 'instagram_reel_deliveries';
  const urlColumn = kind === 'story' ? 'story_url' : 'reel_url';
  try { await schema(env); }
  catch { throw new SafeError('INSTAGRAM_SCHEMA_FAILED', 503); }
  let connection;
  try { connection = await env.DB.prepare('SELECT * FROM instagram_connections_v2 WHERE target = ?').bind(STORAGE_TARGET).first(); }
  catch { throw new SafeError('INSTAGRAM_CONNECTION_READ_FAILED', 503); }
  if (!connection || connection.expires_at <= Date.now()) return { status: 'not_connected' };
  const pick = await currentFreePick(env, fetchImpl, kind);
  if (!publicationDateAllowed(env, pick.operatingDate) || (kind === 'reel' && pick.operatingDate < String(env.INSTAGRAM_REEL_NOT_BEFORE_DATE || '9999-12-31'))) return { status: 'before_activation_date' };
  let row;
  try { row = await env.DB.prepare(`SELECT * FROM ${table} WHERE pick_id = ?`).bind(pick.pickId).first(); }
  catch { throw new SafeError(`INSTAGRAM_${kind.toUpperCase()}_READ_FAILED`, 503); }
  if (row?.state === 'published') return { status: 'published', mediaId: row.media_id };
  if (row && !['container_created'].includes(row.state)) return { status: row.state };
  const operation = crypto.randomUUID();
  let token;
  try { token = await decrypt(connection.encrypted_token, env); }
  catch { throw new SafeError('INSTAGRAM_TOKEN_DECRYPT_FAILED', 503); }
  if (!row) {
    if (kind === 'reel') {
      const sequence = await env.DB.prepare("SELECT COUNT(*) AS count FROM instagram_reel_deliveries WHERE state = 'published'").first();
      pick.caption = freePickReelCaption(Number(sequence?.count || 0), pick);
    }
    let reserved;
    try { reserved = await env.DB.prepare(`INSERT INTO ${table} (pick_id, operating_date, ${urlColumn}, state, attempted_at, updated_at) VALUES (?, ?, ?, 'creating_container', ?, ?) ON CONFLICT DO NOTHING`).bind(pick.pickId, pick.operatingDate, pick.mediaUrl, Date.now(), Date.now()).run(); }
    catch { throw new SafeError(`INSTAGRAM_${kind.toUpperCase()}_RESERVATION_FAILED`, 503); }
    if (reserved.meta.changes !== 1) return { status: 'already_reserved' };
    try {
      const containerId = await providerPost(env, operation, `${kind}_create`, { accountId: connection.account_id, mediaUrl: pick.mediaUrl, caption: pick.caption, token }, fetchImpl);
      await env.DB.prepare(`UPDATE ${table} SET state='container_created', container_id=?, updated_at=? WHERE pick_id=? AND state='creating_container'`).bind(containerId, Date.now(), pick.pickId).run();
      row = { ...pick, state: 'container_created', container_id: containerId };
    } catch (error) {
      await env.DB.prepare(`UPDATE ${table} SET state='held', last_error='CONTAINER_CREATE_UNCERTAIN', updated_at=? WHERE pick_id=?`).bind(Date.now(), pick.pickId).run();
      throw error;
    }
  }
  const container = await provider(env, operation, `container_status:${row.container_id}`, { token }, fetchImpl);
  if (String(container.status_code || '').toUpperCase() !== 'FINISHED') return { status: 'processing' };
  const claimed = await env.DB.prepare(`UPDATE ${table} SET state='publishing', updated_at=? WHERE pick_id=? AND state='container_created'`).bind(Date.now(), pick.pickId).run();
  if (claimed.meta.changes !== 1) return { status: 'already_claimed' };
  try {
    const mediaId = await providerPost(env, operation, `${kind}_publish`, { accountId: connection.account_id, containerId: row.container_id, token }, fetchImpl);
    const now = Date.now();
    await env.DB.prepare(`UPDATE ${table} SET state='published', media_id=?, published_at=?, updated_at=?, last_error=NULL WHERE pick_id=?`).bind(mediaId, now, now, pick.pickId).run();
    await audit(env, operation, `${kind.toUpperCase()}_PUBLISHED`, 'SUCCEEDED');
    return { status: 'published', mediaId };
  } catch (error) {
    await env.DB.prepare(`UPDATE ${table} SET state='held', last_error='PUBLISH_UNCERTAIN', updated_at=? WHERE pick_id=?`).bind(Date.now(), pick.pickId).run();
    throw error;
  }
}
const deliverCurrentStory = (env, fetchImpl = fetch) => deliverCurrentMedia(env, fetchImpl, 'story');
const deliverCurrentReel = (env, fetchImpl = fetch) => deliverCurrentMedia(env, fetchImpl, 'reel');

// Long-lived Instagram tokens expire after roughly 60 days. Refresh them
// before that deadline so a missed manual maintenance step cannot silently
// stop Free Pick Reels. An expired or revoked token still needs owner consent.
async function refreshConnectionIfDue(env, fetchImpl = fetch, now = Date.now()) {
  if (!configured(env)) return { status: 'disabled' };
  await schema(env);
  const row = await env.DB.prepare('SELECT * FROM instagram_connections_v2 WHERE target = ?').bind(STORAGE_TARGET).first();
  if (!row) return { status: 'not_connected' };
  if (row.expires_at <= now) return { status: 'expired_reauthorize' };
  if (row.expires_at - now > 14 * 86400000 || now - row.issued_at < 86400000) return { status: 'not_due' };
  const token = await decrypt(row.encrypted_token, env);
  const operation = crypto.randomUUID();
  identity(await provider(env, operation, 'profile', { token }, fetchImpl), row.account_id);
  const refreshed = tokenResult(await provider(env, operation, 'refresh', { token }, fetchImpl));
  const updated = await env.DB.prepare('UPDATE instagram_connections_v2 SET encrypted_token = ?, issued_at = ?, expires_at = ?, checked_at = ? WHERE target = ? AND encrypted_token = ? RETURNING target').bind(await encrypt(refreshed.access_token, env), now, now + refreshed.expires_in * 1000, now, STORAGE_TARGET, row.encrypted_token).first();
  if (!updated) return { status: 'already_refreshed' };
  await audit(env, operation, 'TOKEN_REFRESHED', 'SUCCEEDED');
  return { status: 'refreshed' };
}

async function deliverCalendarStories(env, fetchImpl = fetch) {
  if (!configured(env) || !publishingEnabled(env)) return { status: 'disabled' };
  await schema(env);
  let rows;
  try {
    rows = await env.DB.prepare(`SELECT id, pacific_date AS date, scheduled_at AS scheduledAt, media_key AS mediaKey,
      ig_state AS state, ig_container_id AS containerId FROM calendar_posts
      WHERE ig_state IN ('approved','container_created') AND scheduled_at <= ?
      ORDER BY scheduled_at LIMIT 10`).bind(new Date().toISOString()).all();
  } catch { return { status: 'calendar_table_unavailable' }; }
  const connection = await env.DB.prepare('SELECT * FROM instagram_connections_v2 WHERE target = ?').bind(STORAGE_TARGET).first();
  if (!connection || connection.expires_at <= Date.now()) return { status: 'not_connected', pending: rows.results.length };
  const token = await decrypt(connection.encrypted_token, env);
  const publisherOrigin = String(env.FREE_PICK_API_ORIGIN || '').replace(/\/$/, '');
  if (!/^https:\/\/[^/]+$/.test(publisherOrigin)) throw new SafeError('CALENDAR_MEDIA_ORIGIN_INVALID', 503);
  for (const row of rows.results) {
    const operation = crypto.randomUUID();
    if (row.state === 'approved') {
      const reels = await env.DB.prepare("SELECT COUNT(DISTINCT pick_id) AS count FROM instagram_reel_deliveries WHERE operating_date=? AND state='published'").bind(row.date).first();
      let freeXCount = 0;
      try {
        const freeX = await env.DB.prepare("SELECT scheduled_at AS scheduledAt FROM approved_posts WHERE id LIKE 'free-x-%' AND status='published' AND scheduled_at >= ? AND scheduled_at < ?")
          .bind(`${row.date}T00:00:00Z`, new Date(Date.parse(`${row.date}T00:00:00Z`) + 2 * 86400000).toISOString()).all();
        freeXCount = freeX.results.filter(post => pacificDate(new Date(post.scheduledAt)) === row.date).length;
      } catch { /* Existing Reel receipts still provide the floor. */ }
      const calendar = await env.DB.prepare("SELECT COUNT(*) AS count FROM calendar_posts WHERE pacific_date=? AND id<>? AND (x_state='published' OR ig_state='published')").bind(row.date, row.id).first();
      if (Math.max(Number(reels?.count || 0), freeXCount) + Number(calendar?.count || 0) >= 4) {
        await env.DB.prepare("UPDATE calendar_posts SET ig_state='held', ig_error='FOUR_DAILY_CONTENT_SLOTS_USED' WHERE id=? AND ig_state='approved'").bind(row.id).run();
        continue;
      }
    }
    if (row.state === 'approved' && Date.now() - Date.parse(row.scheduledAt) > 20 * 60_000) {
      await env.DB.prepare("UPDATE calendar_posts SET ig_state='held', ig_error='MISSED_APPROVED_SLOT' WHERE id=? AND ig_state='approved'").bind(row.id).run();
      continue;
    }
    if (!/^calendar\/cal-\d{8}-[a-z]{3}\d{4}-[a-f0-9]{64}\.jpg$/.test(row.mediaKey)) {
      await env.DB.prepare("UPDATE calendar_posts SET ig_state='held', ig_error='INVALID_MEDIA_KEY' WHERE id=? AND ig_state='approved'").bind(row.id).run();
      continue;
    }
    try {
      let containerId = row.containerId;
      if (row.state === 'approved') {
        const claim = await env.DB.prepare("UPDATE calendar_posts SET ig_state='creating_container', ig_attempted_at=? WHERE id=? AND ig_state='approved'").bind(new Date().toISOString(), row.id).run();
        if (claim.meta.changes !== 1) continue;
        const match = /^calendar\/(cal-\d{8}-[a-z]{3}\d{4})-([a-f0-9]{64})\.jpg$/.exec(row.mediaKey);
        const mediaUrl = `${publisherOrigin}/media/calendar/${match[1]}/${match[2]}.jpg`;
        containerId = await providerPost(env, operation, 'story_create', { accountId: connection.account_id, mediaUrl, token }, fetchImpl);
        await env.DB.prepare("UPDATE calendar_posts SET ig_state='container_created', ig_container_id=?, ig_error=NULL WHERE id=? AND ig_state='creating_container'").bind(containerId, row.id).run();
      }
      const container = await provider(env, operation, `container_status:${containerId}`, { token }, fetchImpl);
      if (String(container.status_code || '').toUpperCase() !== 'FINISHED') continue;
      const claim = await env.DB.prepare("UPDATE calendar_posts SET ig_state='publishing' WHERE id=? AND ig_state='container_created'").bind(row.id).run();
      if (claim.meta.changes !== 1) continue;
      const mediaId = await providerPost(env, operation, 'story_publish', { accountId: connection.account_id, containerId, token }, fetchImpl);
      await env.DB.prepare("UPDATE calendar_posts SET ig_state='published', ig_media_id=?, ig_error=NULL WHERE id=? AND ig_state='publishing'").bind(mediaId, row.id).run();
      await audit(env, operation, 'CALENDAR_STORY_PUBLISHED', 'SUCCEEDED');
    } catch (error) {
      await env.DB.prepare("UPDATE calendar_posts SET ig_state='held', ig_error=? WHERE id=? AND ig_state IN ('creating_container','container_created','publishing')").bind(error instanceof SafeError ? error.message : 'CALENDAR_PROVIDER_UNCERTAIN', row.id).run();
      console.error(JSON.stringify({ service: 'calendar-story', id: row.id, error: error instanceof SafeError ? error.message : 'CALENDAR_PROVIDER_UNCERTAIN' }));
    }
  }
  return { status: 'checked', count: rows.results.length };
}

async function deliverApprovedResultStories(env, fetchImpl = fetch) {
  if (!configured(env) || !publishingEnabled(env)) return { status: 'disabled' };
  await schema(env);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS instagram_result_stories (
    pick_id TEXT PRIMARY KEY, result_digest TEXT NOT NULL, image_key TEXT NOT NULL,
    approved_by TEXT NOT NULL, verified_at TEXT NOT NULL, source TEXT NOT NULL,
    approved_copy TEXT NOT NULL, created_at TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'approved', container_id TEXT, media_id TEXT,
    attempted_at TEXT, published_at TEXT, last_error TEXT
  )`).run();
  const { results } = await env.DB.prepare(`SELECT pick_id AS pickId, image_key AS imageKey,
    state, container_id AS containerId FROM instagram_result_stories
    WHERE state IN ('approved','container_created') ORDER BY created_at LIMIT 5`).all();
  if (!results.length) return { status: 'empty' };
  const connection = await env.DB.prepare('SELECT * FROM instagram_connections_v2 WHERE target=?').bind(STORAGE_TARGET).first();
  if (!connection || connection.expires_at <= Date.now()) return { status: 'not_connected', pending: results.length };
  const token = await decrypt(connection.encrypted_token, env);
  const origin = String(env.FREE_PICK_API_ORIGIN || 'https://bettinghub-publisher.kobedirwin.workers.dev').replace(/\/$/, '');
  if (!/^https:\/\/[^/]+$/.test(origin)) throw new SafeError('RESULT_STORY_MEDIA_ORIGIN_INVALID', 503);
  for (const row of results) {
    const operation = crypto.randomUUID();
    if (!/^free-picks\/result-story\/[A-Za-z0-9_-]{4,160}-[a-f0-9]{64}\.jpg$/.test(row.imageKey)) {
      await env.DB.prepare("UPDATE instagram_result_stories SET state='held',last_error='INVALID_MEDIA_KEY' WHERE pick_id=? AND state='approved'").bind(row.pickId).run();
      continue;
    }
    try {
      let containerId = row.containerId;
      if (row.state === 'approved') {
        const claim = await env.DB.prepare("UPDATE instagram_result_stories SET state='creating_container',attempted_at=? WHERE pick_id=? AND state='approved'")
          .bind(new Date().toISOString(), row.pickId).run();
        if (claim.meta.changes !== 1) continue;
        const hash = row.imageKey.match(/-([a-f0-9]{64})\.jpg$/)[1];
        const mediaUrl = `${origin}/media/free-pick/result-story/${row.pickId}/${hash}.jpg`;
        containerId = await providerPost(env, operation, 'story_create', { accountId: connection.account_id, mediaUrl, token }, fetchImpl);
        await env.DB.prepare("UPDATE instagram_result_stories SET state='container_created',container_id=?,last_error=NULL WHERE pick_id=? AND state='creating_container'")
          .bind(containerId, row.pickId).run();
      }
      const container = await provider(env, operation, `container_status:${containerId}`, { token }, fetchImpl);
      if (String(container.status_code || '').toUpperCase() !== 'FINISHED') continue;
      const claim = await env.DB.prepare("UPDATE instagram_result_stories SET state='publishing' WHERE pick_id=? AND state='container_created'").bind(row.pickId).run();
      if (claim.meta.changes !== 1) continue;
      const mediaId = await providerPost(env, operation, 'story_publish', { accountId: connection.account_id, containerId, token }, fetchImpl);
      await env.DB.prepare("UPDATE instagram_result_stories SET state='published',media_id=?,published_at=?,last_error=NULL WHERE pick_id=? AND state='publishing'")
        .bind(mediaId, new Date().toISOString(), row.pickId).run();
      await audit(env, operation, 'APPROVED_RESULT_STORY_PUBLISHED', 'SUCCEEDED');
    } catch (error) {
      await env.DB.prepare("UPDATE instagram_result_stories SET state='held',last_error=? WHERE pick_id=? AND state IN ('creating_container','container_created','publishing')")
        .bind(error instanceof SafeError ? error.message : 'RESULT_STORY_PROVIDER_UNCERTAIN', row.pickId).run();
      console.error(JSON.stringify({ service: 'result-story', pickId: row.pickId,
        error: error instanceof SafeError ? error.message : 'RESULT_STORY_PROVIDER_UNCERTAIN' }));
    }
  }
  return { status: 'checked', count: results.length };
}
function single(data) {
  if (Array.isArray(data?.data)) {
    if (data.data.length !== 1) throw new SafeError('INSTAGRAM_AMBIGUOUS_ACCOUNT', 403);
    return data.data[0];
  }
  if (!data || typeof data !== 'object') throw new SafeError('PROVIDER_INVALID_RESPONSE', 502);
  return data;
}
function identity(data, expectedId) {
  const profile = single(data);
  if (typeof profile.username !== 'string' || profile.username.toLowerCase() !== TARGET) throw new SafeError('WRONG_INSTAGRAM_ACCOUNT_USE_THBETTINGHUB', 403);
  if (String(profile.account_type).toUpperCase() !== 'BUSINESS') throw new SafeError('INSTAGRAM_BUSINESS_ACCOUNT_REQUIRED', 403);
  if (typeof profile.user_id !== 'string' || !/^\d+$/.test(profile.user_id)) throw new SafeError('INSTAGRAM_ACCOUNT_ID_MISSING', 502);
  if (expectedId && String(profile.user_id) !== expectedId) throw new SafeError('INSTAGRAM_ACCOUNT_ID_CHANGED', 409);
  return String(profile.user_id);
}
function tokenResult(data) {
  const token = single(data);
  if (typeof token.access_token !== 'string' || !token.access_token || token.access_token.length > 8192 || !Number.isSafeInteger(token.expires_in) || token.expires_in <= 0 || token.expires_in > 90 * 86400) throw new SafeError('INSTAGRAM_TOKEN_EXPIRY_INVALID', 502);
  return token;
}
async function cipherKey(env) {
  return crypto.subtle.importKey('raw', Uint8Array.from(atob(env.INSTAGRAM_TOKEN_ENCRYPTION_KEY), char => char.charCodeAt(0)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
function base64(bytes) { return btoa(String.fromCharCode(...bytes)); }
async function encrypt(token, env) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(`instagram:${STORAGE_TARGET}`) }, await cipherKey(env), encoder.encode(token));
  return `${base64(iv)}.${base64(new Uint8Array(ciphertext))}`;
}
async function decrypt(value, env) {
  const [iv, ciphertext] = value.split('.').map(part => Uint8Array.from(atob(part), char => char.charCodeAt(0)));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(`instagram:${STORAGE_TARGET}`) }, await cipherKey(env), ciphertext));
}

async function connect(request, env, operation, fetchImpl) {
  const url = new URL(request.url);
  const state = url.searchParams.get('state') || '';
  const browser = browserCookie(request);
  if (!/^[a-f0-9]{64}$/.test(state) || !/^[a-f0-9]{64}$/.test(browser)) throw new SafeError('INVALID_OR_EXPIRED_INSTAGRAM_STATE', 403);
  const stateDigest = await hash(state);
  const claimedAt = Date.now();
  const claimed = await env.DB.prepare(`UPDATE instagram_oauth_states SET consumed_at = ? WHERE digest = ? AND browser_digest = ? AND consumed_at IS NULL AND expires_at > ? RETURNING digest`).bind(claimedAt, stateDigest, await hash(browser), claimedAt).first();
  if (!claimed) throw new SafeError('INVALID_OR_EXPIRED_INSTAGRAM_STATE', 403);
  if (url.searchParams.has('error')) throw new SafeError('INSTAGRAM_AUTHORIZATION_DECLINED', 403);
  const code = url.searchParams.get('code') || '';
  if (!code || code.length > 4096) throw new SafeError('INSTAGRAM_AUTHORIZATION_CODE_MISSING');
  const form = new FormData();
  for (const [name, value] of Object.entries({ client_id: env.INSTAGRAM_APP_ID, client_secret: env.INSTAGRAM_APP_SECRET, grant_type: 'authorization_code', redirect_uri: `${origin(env)}${CALLBACK}`, code })) form.set(name, value);
  const short = single(await provider(env, operation, 'code_exchange', { method: 'POST', body: form }, fetchImpl));
  const granted = Array.isArray(short.permissions) ? short.permissions : String(short.permissions || '').split(/[,\s]+/);
  if (!SCOPES.every(scope => granted.includes(scope))) throw new SafeError('INSTAGRAM_REQUIRED_PERMISSIONS_NOT_GRANTED', 403);
  if (typeof short.access_token !== 'string' || !short.access_token || short.access_token.length > 8192) throw new SafeError('INSTAGRAM_TOKEN_MISSING', 502);
  const long = tokenResult(await provider(env, operation, 'long_token_exchange', { token: short.access_token }, fetchImpl));
  const old = await env.DB.prepare('SELECT account_id FROM instagram_connections_v2 WHERE target = ?').bind(STORAGE_TARGET).first();
  const accountId = identity(await provider(env, operation, 'profile', { token: long.access_token }, fetchImpl), old?.account_id);
  const now = Date.now();
  // Recheck state inside the write: disconnect/expiry during provider calls must
  // not allow an in-flight callback to reinstall a removed credential.
  const stored = await env.DB.prepare(`INSERT INTO instagram_connections_v2 (target, account_id, encrypted_token, granted_scopes, issued_at, expires_at, checked_at) SELECT ?, ?, ?, ?, ?, ?, ? FROM instagram_oauth_states WHERE digest = ? AND consumed_at = ? AND expires_at > ? ON CONFLICT(target) DO UPDATE SET encrypted_token = excluded.encrypted_token, granted_scopes = excluded.granted_scopes, issued_at = excluded.issued_at, expires_at = excluded.expires_at, checked_at = excluded.checked_at WHERE instagram_connections_v2.account_id = excluded.account_id RETURNING target`).bind(STORAGE_TARGET, accountId, await encrypt(long.access_token, env), JSON.stringify(SCOPES), now, now + long.expires_in * 1000, now, stateDigest, claimedAt, now).first();
  if (!stored) throw new SafeError('INSTAGRAM_CONNECTION_CHANGED_RECHECK', 409);
  await audit(env, operation, 'ACCOUNT_CONNECTED', 'SUCCEEDED');
  return page(`Connected @${TARGET} successfully. Let Zakai know so we can run the read-only account check before any publishing test.`, { cookie: cookie('', 0) });
}

// This private route is callable only by the Discord bot after it verifies the
// database approval and the digest of the exact bot-owned review attachment.
// D1 serializes provider attempts; ambiguous writes are never retried blindly.
async function deliverApprovedMeme(env, input, operation, fetchImpl) {
  if (!reelsEnabled(env)) return { status: 'disabled' };
  const { sourceId, digest, videoUrl, caption, channelId } = input || {};
  let url;
  try { url = new URL(videoUrl); } catch { throw new SafeError('MEME_INPUT_INVALID', 400); }
  if (!/^\d{5,32}$/.test(sourceId || '') || !/^[a-f0-9]{16}$/.test(digest || '') ||
      !/^\d{17,20}$/.test(channelId || '') || channelId !== env.INSTAGRAM_MEME_APPROVAL_CHANNEL_ID ||
      url.protocol !== 'https:' || url.hostname !== 'cdn.discordapp.com' || url.username || url.password || url.port ||
      !new RegExp(`^/attachments/${channelId}/\\d{17,20}/instagram-meme\\.mp4$`).test(url.pathname) ||
      typeof caption !== 'string' || !caption.trim() || caption.length > 2200) throw new SafeError('MEME_INPUT_INVALID', 400);
  const connection = await env.DB.prepare('SELECT * FROM instagram_connections_v2 WHERE target = ?').bind(STORAGE_TARGET).first();
  if (!connection || connection.expires_at <= Date.now()) return { status: 'not_connected' };
  const token = await decrypt(connection.encrypted_token, env);
  let row = await env.DB.prepare('SELECT * FROM instagram_meme_deliveries WHERE source_id=?').bind(sourceId).first();
  if (row && row.digest !== digest) throw new SafeError('MEME_APPROVAL_MISMATCH', 409);
  if (!row) {
    const reserved = await env.DB.prepare("INSERT INTO instagram_meme_deliveries(source_id,digest,state,updated_at) VALUES (?,?,'creating',?) ON CONFLICT DO NOTHING").bind(sourceId,digest,Date.now()).run();
    if (reserved.meta.changes !== 1) return { status:'already_reserved' };
    try {
      const containerId = await providerPost(env,operation,'reel_create',{accountId:connection.account_id,mediaUrl:url.toString(),caption,token},fetchImpl);
      await env.DB.prepare("UPDATE instagram_meme_deliveries SET state='container_created',container_id=?,updated_at=? WHERE source_id=? AND state='creating'").bind(containerId,Date.now(),sourceId).run();
      row = {state:'container_created',container_id:containerId};
    } catch { await env.DB.prepare("UPDATE instagram_meme_deliveries SET state='held',last_error='CONTAINER_CREATE_UNCERTAIN',updated_at=? WHERE source_id=? AND state='creating'").bind(Date.now(),sourceId).run(); return {status:'held'}; }
  }
  if (row.state === 'published') return { status:'published',mediaId:row.media_id };
  if (row.state === 'creating' || row.state === 'publishing') {
    if (Date.now()-row.updated_at < 15*60*1000) return {status:'processing'};
    return {status:'held'}; // An interrupted provider write needs reconciliation.
  }
  if (row.state === 'creating' || row.state === 'publishing') return { status:'processing' };
  if (row.state !== 'container_created') return { status:row.state };
  let container;
  try { container = await provider(env,operation,`container_status:${row.container_id}`,{token},fetchImpl); }
  catch { return {status:'processing'}; }
  const status = String(container.status_code || '').toUpperCase();
  if (status === 'ERROR' || status === 'EXPIRED') {
    await env.DB.prepare("UPDATE instagram_meme_deliveries SET state='held',last_error='CONTAINER_FAILED',updated_at=? WHERE source_id=? AND state='container_created'").bind(Date.now(),sourceId).run();
    return {status:'held'};
  }
  if (status !== 'FINISHED') return {status:'processing'};
  const claim = await env.DB.prepare("UPDATE instagram_meme_deliveries SET state='publishing',updated_at=? WHERE source_id=? AND state='container_created'").bind(Date.now(),sourceId).run();
  if (claim.meta.changes !== 1) return {status:'already_reserved'};
  try {
    const mediaId = await providerPost(env,operation,'reel_publish',{accountId:connection.account_id,containerId:row.container_id,token,memePublish:true},fetchImpl);
    await env.DB.prepare("UPDATE instagram_meme_deliveries SET state='published',media_id=?,updated_at=? WHERE source_id=? AND state='publishing'").bind(mediaId,Date.now(),sourceId).run();
    return {status:'published',mediaId};
  } catch { await env.DB.prepare("UPDATE instagram_meme_deliveries SET state='held',last_error='PUBLISH_UNCERTAIN',updated_at=? WHERE source_id=? AND state='publishing'").bind(Date.now(),sourceId).run();return {status:'held'}; }
}

/** @param {Request} request @param {Cloudflare.Env} env @param {typeof fetch} fetchImpl @returns {Promise<Response>} */
export async function handle(request, env, fetchImpl = fetch) {
  const operation = crypto.randomUUID();
  const url = new URL(request.url);
  const isCallback = url.pathname === CALLBACK;
  try {
    if (url.pathname === '/health' && request.method === 'GET') return json({ service: 'bettinghub-instagram', configured: configured(env), publishingEnabled: publishingEnabled(env), reelsEnabled: reelsEnabled(env), mode: publishingEnabled(env) ? reelsEnabled(env) ? 'story-and-reel-publisher' : 'story-publisher' : 'connection-only', workerVersion: env.CF_VERSION_METADATA?.id || null });
    if (url.origin !== origin(env)) return json({ error: 'NOT_FOUND' }, 404);
    if (url.pathname === '/internal/instagram/reel-auth' && request.method === 'GET') {
      const key = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1];
      if (!key || !(env.INSTAGRAM_MEME_PUBLISH_SECRET?.length >= 32) || !await equal(key,env.INSTAGRAM_MEME_PUBLISH_SECRET))
        return json({ error:'UNAUTHORIZED' },401);
      if (!configured(env) || !reelsEnabled(env)) return json({ verified:false },503);
      const row = await env.DB.prepare('SELECT * FROM instagram_connections_v2 WHERE target = ?').bind(STORAGE_TARGET).first();
      if (!row || row.expires_at <= Date.now() || !SCOPES.every(scope=>JSON.parse(row.granted_scopes).includes(scope)))
        return json({ verified:false },403);
      const token = await decrypt(row.encrypted_token,env);
      const get = async resource => {
        const response = await fetchImpl('https://graph.instagram.com/'+env.INSTAGRAM_API_VERSION+'/'+resource,
          { headers:{ Authorization:'Bearer '+token },redirect:'manual',signal:AbortSignal.timeout(10000) });
        if (!response.ok) throw providerRejection(await readJson(response.body));
        return readJson(response.body);
      };
      const media=url.searchParams.get('media');
      if (media) {
        if (!/^\d+$/.test(media) || !await env.DB.prepare("SELECT source_id FROM instagram_meme_deliveries WHERE media_id=? AND state='published'").bind(media).first())
          return json({error:'NOT_FOUND'},404);
        const {permalink}=await get(media+'?fields=permalink');
        return json({permalink});
      }
      identity(await get('me?fields=user_id,username,account_type'),row.account_id);
      const limit=await get(row.account_id+'/content_publishing_limit?fields=quota_usage,config');
      const quota=limit.data?.[0];
      return json({target:TARGET,verified:Number.isFinite(quota?.quota_usage) && quota.quota_usage < quota.config?.quota_total});
    }
    if (url.pathname === '/internal/instagram/approved-meme') {
      if (request.method !== 'POST') return json({error:'METHOD_NOT_ALLOWED'},405);
      const supplied = request.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1] || '';
      if (!env.INSTAGRAM_MEME_PUBLISH_SECRET || env.INSTAGRAM_MEME_PUBLISH_SECRET.length < 32 || !supplied || !await equal(supplied,env.INSTAGRAM_MEME_PUBLISH_SECRET)) return json({error:'UNAUTHORIZED'},401);
      if (!configured(env)) return json({error:'INSTAGRAM_SETUP_REQUIRED'},503);
      await schema(env);
      return json(await deliverApprovedMeme(env,await readJson(request.body),operation,fetchImpl));
    }
    const isOperator = url.pathname.startsWith('/operator/');
    if (isOperator && !await operator(request, env)) return json({ error: 'UNAUTHORIZED' }, 401);
    const known = ['/operator/instagram/invite', '/operator/instagram/status', '/operator/instagram/check', '/operator/instagram/refresh', '/operator/instagram/disconnect', '/operator/instagram/story-status', '/operator/instagram/publish-current-story', '/operator/instagram/reel-status', '/operator/instagram/publish-current-reel', '/connect/instagram', '/auth/instagram/start', CALLBACK].includes(url.pathname);
    if (!known) return json({ error: 'NOT_FOUND' }, 404);
    const allowed = ['/operator/instagram/status', '/connect/instagram', CALLBACK].includes(url.pathname) ? 'GET' : 'POST';
    if (request.method !== allowed) return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
    if (!configured(env)) return json({ error: 'INSTAGRAM_SETUP_REQUIRED' }, 503);
    await schema(env);
    if (url.pathname === '/operator/instagram/publish-current-story') return json(await deliverCurrentStory(env, fetchImpl));
    if (url.pathname === '/operator/instagram/publish-current-reel') return json(await deliverCurrentReel(env, fetchImpl));
    if (url.pathname === '/operator/instagram/story-status') {
      const delivery = await env.DB.prepare('SELECT pick_id AS pickId, operating_date AS operatingDate, state, media_id AS mediaId, published_at AS publishedAt, last_error AS lastError FROM instagram_story_deliveries ORDER BY updated_at DESC LIMIT 1').first();
      return json({ delivery: delivery || null, publishingEnabled: publishingEnabled(env) });
    }
    if (url.pathname === '/operator/instagram/reel-status') {
      const delivery = await env.DB.prepare('SELECT pick_id AS pickId, operating_date AS operatingDate, state, media_id AS mediaId, published_at AS publishedAt, last_error AS lastError FROM instagram_reel_deliveries ORDER BY updated_at DESC LIMIT 1').first();
      return json({ delivery: delivery || null, reelsEnabled: reelsEnabled(env) });
    }
    if (url.pathname === '/operator/instagram/invite') {
      const invite = randomToken();
      await env.DB.batch([
        env.DB.prepare('INSERT INTO instagram_connect_invites (digest, expires_at) VALUES (?, ?)').bind(await hash(invite), Date.now() + 24 * 3600000),
        auditStatement(env, operation, 'INVITE_CREATED', 'SUCCEEDED'),
      ]);
      return json({ authorizeUrl: `${origin(env)}/connect/instagram?invite=${invite}`, expiresInSeconds: 86400, target: TARGET, publishingEnabled: false }, 201);
    }
    if (url.pathname === '/connect/instagram') {
      const invite = url.searchParams.get('invite') || '';
      if (!/^[a-f0-9]{64}$/.test(invite)) throw new SafeError('INVALID_OR_EXPIRED_INSTAGRAM_INVITE', 403);
      const row = await env.DB.prepare('SELECT digest FROM instagram_connect_invites WHERE digest = ? AND consumed_at IS NULL AND expires_at > ?').bind(await hash(invite), Date.now()).first();
      if (!row) throw new SafeError('INVALID_OR_EXPIRED_INSTAGRAM_INVITE', 403);
      return page(`Kobe: authorize only your @${TARGET} Business account. Instagram will ask for profile access and content-publishing permission. No password is shared with Zakai. Reconnecting restores the existing publishing connection.`, { invite });
    }
    if (url.pathname === '/auth/instagram/start') {
      if (request.headers.get('origin') !== origin(env)) throw new SafeError('INVALID_INSTAGRAM_START_ORIGIN', 403);
      const input = await readJsonForm(request);
      const invite = input.get('invite') || '';
      if (!/^[a-f0-9]{64}$/.test(invite)) throw new SafeError('INVALID_OR_EXPIRED_INSTAGRAM_INVITE', 403);
      const claimed = await env.DB.prepare('UPDATE instagram_connect_invites SET consumed_at = ? WHERE digest = ? AND consumed_at IS NULL AND expires_at > ? RETURNING digest').bind(Date.now(), await hash(invite), Date.now()).first();
      if (!claimed) throw new SafeError('INVALID_OR_EXPIRED_INSTAGRAM_INVITE', 403);
      const state = randomToken();
      const browser = randomToken();
      await env.DB.batch([
        env.DB.prepare('INSERT INTO instagram_oauth_states (digest, browser_digest, expires_at) VALUES (?, ?, ?)').bind(await hash(state), await hash(browser), Date.now() + 600000),
        auditStatement(env, operation, 'AUTHORIZATION_STARTED', 'SUCCEEDED'),
      ]);
      // Reuse Instagram's existing login; the callback still verifies the exact
      // business username and pins subsequent connections to the account ID.
      const auth = new URL('https://www.instagram.com/oauth/authorize');
      for (const [name, value] of Object.entries({ client_id: env.INSTAGRAM_APP_ID, redirect_uri: `${origin(env)}${CALLBACK}`, response_type: 'code', scope: SCOPES.join(','), state, enable_fb_login: 'false' })) auth.searchParams.set(name, value);
      return response(null, 302, { location: auth.toString(), 'set-cookie': cookie(browser) });
    }
    if (isCallback) return await connect(request, env, operation, fetchImpl);
    const row = await env.DB.prepare('SELECT * FROM instagram_connections_v2 WHERE target = ?').bind(STORAGE_TARGET).first();
    if (url.pathname === '/operator/instagram/status') return json({ connected: Boolean(row), target: TARGET, accountId: row?.account_id || null, expiresAt: row ? new Date(row.expires_at).toISOString() : null, tokenExpired: row ? row.expires_at <= Date.now() : null, lastCheckedAt: row ? new Date(row.checked_at).toISOString() : null, publishingEnabled: publishingEnabled(env) });
    if (url.pathname === '/operator/instagram/disconnect') {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM instagram_connections_v2 WHERE target = ?').bind(STORAGE_TARGET),
        env.DB.prepare('DELETE FROM instagram_connect_invites'),
        env.DB.prepare('DELETE FROM instagram_oauth_states'),
        auditStatement(env, operation, 'ACCOUNT_DISCONNECTED_LOCALLY', 'SUCCEEDED'),
      ]);
      return json({ connected: false, publishingEnabled: false, providerRevocationRequired: true });
    }
    if (!row) throw new SafeError('INSTAGRAM_NOT_CONNECTED', 409);
    if (row.expires_at <= Date.now()) throw new SafeError('INSTAGRAM_TOKEN_EXPIRED_REAUTHORIZE', 409);
    if (url.pathname === '/operator/instagram/refresh' && Date.now() - row.issued_at < 86400000) throw new SafeError('INSTAGRAM_REFRESH_TOO_EARLY', 409);
    const token = await decrypt(row.encrypted_token, env);
    identity(await provider(env, operation, 'profile', { token }, fetchImpl), row.account_id);
    if (url.pathname === '/operator/instagram/check') {
      const verified = await env.DB.prepare('UPDATE instagram_connections_v2 SET checked_at = ? WHERE target = ? AND encrypted_token = ? RETURNING target').bind(Date.now(), STORAGE_TARGET, row.encrypted_token).first();
      if (!verified) throw new SafeError('INSTAGRAM_CONNECTION_CHANGED_RECHECK', 409);
      await audit(env, operation, 'READ_ONLY_ACCOUNT_CHECK', 'SUCCEEDED');
      return json({ verified: true, target: TARGET, businessAccount: true, publishingEnabled: publishingEnabled(env), operationId: operation });
    }
    const refreshed = tokenResult(await provider(env, operation, 'refresh', { token }, fetchImpl));
    const now = Date.now();
    const updated = await env.DB.prepare('UPDATE instagram_connections_v2 SET encrypted_token = ?, issued_at = ?, expires_at = ?, checked_at = ? WHERE target = ? AND encrypted_token = ? RETURNING target').bind(await encrypt(refreshed.access_token, env), now, now + refreshed.expires_in * 1000, now, STORAGE_TARGET, row.encrypted_token).first();
    if (!updated) throw new SafeError('INSTAGRAM_CONNECTION_CHANGED_RECHECK', 409);
    await audit(env, operation, 'TOKEN_REFRESHED', 'SUCCEEDED');
    return json({ refreshed: true, publishingEnabled: false, expiresAt: new Date(now + refreshed.expires_in * 1000).toISOString() });
  } catch (error) {
    const code = error instanceof SafeError ? error.message : 'INSTAGRAM_CONNECTION_FAILED';
    const status = error instanceof SafeError ? error.status : 500;
    // Never log request URLs, invite/state values, OAuth codes, raw provider errors or tokens.
    console.error(JSON.stringify({ service: 'instagram-connection', operationId: operation, error: code }));
    if (configured(env)) {
      try { await audit(env, operation, 'OPERATION_FAILED', code); } catch { /* response still fails closed */ }
    }
    return isCallback ? page(`Connection was not completed. Ask Zakai for a new authorization link and ensure you select @${TARGET}.`, { status, cookie: cookie('', 0) }) : json({ error: code, operationId: operation }, status);
  }
}
async function readJsonForm(request) {
  if (!(request.headers.get('content-type') || '').startsWith('application/x-www-form-urlencoded')) throw new SafeError('INVALID_INSTAGRAM_START_FORM');
  // Bound even chunked request bodies; Content-Length is not trusted.
  if (!request.body) throw new SafeError('INVALID_INSTAGRAM_START_FORM');
  const reader = request.body.getReader();
  let result = '';
  const decoder = new TextDecoder();
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 1024) throw new SafeError('INSTAGRAM_FORM_TOO_LARGE', 413);
      result += decoder.decode(value, { stream: true });
    }
    result += decoder.decode();
    return new URLSearchParams(result);
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
  finally { reader.releaseLock(); }
}

/** @type {ExportedHandler<Cloudflare.Env>} */
const worker = {
  fetch: (request, env) => handle(request, env),
  scheduled: (_controller, env, ctx) => ctx.waitUntil((async () => {
    await refreshConnectionIfDue(env).catch(error => console.error(JSON.stringify({ service: 'instagram-refresh', error: error instanceof SafeError ? error.message : 'TOKEN_REFRESH_FAILED' })));
    await deliverCurrentStory(env).catch(error => console.error(JSON.stringify({ service: 'instagram-story', error: error instanceof SafeError ? error.message : 'STORY_DELIVERY_FAILED' })));
    await deliverCurrentReel(env).catch(error => console.error(JSON.stringify({ service: 'instagram-reel', error: error instanceof SafeError ? error.message : 'REEL_DELIVERY_FAILED' })));
    await deliverCalendarStories(env).catch(error => console.error(JSON.stringify({ service: 'calendar-story', error: error instanceof SafeError ? error.message : 'CALENDAR_DELIVERY_FAILED' })));
    await deliverApprovedResultStories(env).catch(error => console.error(JSON.stringify({ service: 'result-story', error: error instanceof SafeError ? error.message : 'RESULT_STORY_DELIVERY_FAILED' })));
  })()),
};
export default worker;
export const __test = { configured, encrypt, decrypt, identity, hash, readJson, pacificDate, publishingEnabled, reelsEnabled, publicationDateAllowed, refreshConnectionIfDue, deliverCurrentStory, deliverCurrentReel, deliverCalendarStories, deliverApprovedResultStories, freePickReelCaption, SCOPES };
