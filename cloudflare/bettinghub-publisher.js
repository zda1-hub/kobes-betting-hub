import { DISCORD_INVITE_URL } from '../config/discord-invite.mjs';
import { enqueueSocialEmail, dispatchSocialEmails } from './free-pick-social-email.js';
import { collegeLogs, collegeTeamLogs, collegeTeams, collegeStatus, collegeUpstreamStatus, refreshCollegeDay, refreshDueCollege } from './trends-college.js';
import { createOptionalBdlProvider } from './trends-bdl-optional.js';
import { roadToTruck } from './road-to-truck.js';
import { handle as nameWall } from './name-wall.js';
import resultMetadata from '../result-metadata.js';
import { runWarRoomBriefing } from './war-room-briefing.js';
import { runWarRoomJobs } from './war-room-jobs.js';
import { enqueueWarRoomRequest, runWarRoomRequests } from './war-room-requests.js';
const CALLBACK_PATH = "/auth/x/callback";
const START_PATH = "/auth/x/start";
const TOKEN_ENDPOINT = "https://api.x.com/2/oauth2/token";
const AUTHORIZE_ENDPOINT = "https://x.com/i/oauth2/authorize";
const CREATE_POST_ENDPOINT = "https://api.x.com/2/tweets";
const MEDIA_UPLOAD_ENDPOINT = "https://api.x.com/2/media/upload";
const X_SCOPES = ["tweet.read", "tweet.write", "users.read", "media.write", "offline.access"];
const MAX_POST_LENGTH = 280;
const FREE_PICK_STATE_KEY = "free-picks/current.json";
const FREE_PICK_BY_DATE_PREFIX = "free-picks/by-date/";
const FREE_PICK_RESULTS_KEY = "free-picks/verified-results.json";
const FREE_PICK_GATE_KEY = "free-picks/email-gate-enabled";
const FREE_PICK_DAY_STATE_KEY = "free-picks/day-state.json";
const PUBLIC_RESULTS_KEY = "results/verified-results.json";
const FREE_PICK_MAX_BYTES = 5 * 1024 * 1024;
const FREE_PICK_REEL_MAX_BYTES = 20 * 1024 * 1024;
const TREND_EMAIL_MAX_BYTES = 12 * 1024;
const TREND_EMAIL_LEAGUES = new Set(["mlb", "nfl"]);
const RECAP_NOTIFICATION_MAX_BYTES = 12 * 1024;
const ALLOWED_IMAGE_TYPES = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

const X_AUDIT_TABLE = "x_api_call_audit";

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function redactedResponseShape(value, depth = 0) {
  if (depth > 6) return "<depth-limit>";
  if (value === null) return null;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => redactedResponseShape(item, depth + 1));
  if (typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().slice(0, 50).map((key) => [key, redactedResponseShape(value[key], depth + 1)]));
  }
  return `<${typeof value}>`;
}

async function responseShapeHash(response) {
  try {
    return sha256Hex(JSON.stringify(redactedResponseShape(await response.clone().json())));
  } catch {
    return sha256Hex(JSON.stringify({ body: "<non-json>", contentType: response.headers.get("content-type")?.split(";", 1)[0] || null }));
  }
}

async function ensureXApiAudit(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS ${X_AUDIT_TABLE} (
      id TEXT PRIMARY KEY,
      occurred_at TEXT NOT NULL,
      provider TEXT NOT NULL CHECK (provider = 'x'),
      endpoint_class TEXT NOT NULL,
      method TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK (outcome IN ('SUCCEEDED', 'HTTP_ERROR', 'NETWORK_ERROR')),
      response_status INTEGER,
      latency_ms INTEGER NOT NULL CHECK (latency_ms >= 0),
      provider_request_id TEXT,
      request_payload_sha256 TEXT,
      response_payload_sha256 TEXT,
      worker_version TEXT
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_x_api_call_audit_time ON ${X_AUDIT_TABLE} (occurred_at DESC)`),
    env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS x_api_call_audit_no_update
      BEFORE UPDATE ON ${X_AUDIT_TABLE}
      BEGIN SELECT RAISE(ABORT, 'x_api_call_audit is append-only'); END`),
    env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS x_api_call_audit_no_delete
      BEFORE DELETE ON ${X_AUDIT_TABLE}
      BEGIN SELECT RAISE(ABORT, 'x_api_call_audit is append-only'); END`),
  ]);
}

async function recordXApiCall(env, values) {
  try {
    await ensureXApiAudit(env);
    await env.DB.prepare(`INSERT INTO ${X_AUDIT_TABLE} (
      id, occurred_at, provider, endpoint_class, method, trigger_type, outcome,
      response_status, latency_ms, provider_request_id, request_payload_sha256,
      response_payload_sha256, worker_version
    ) VALUES (?, ?, 'x', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(
        crypto.randomUUID(), new Date().toISOString(), values.endpointClass,
        values.method, values.triggerType, values.outcome, values.responseStatus,
        values.latencyMs, values.providerRequestId, values.requestPayloadSha256,
        values.responsePayloadSha256, env.CF_VERSION_METADATA?.id || env.WORKER_VERSION || null,
      ).run();
  } catch (error) {
    console.error("Unable to persist X API audit event", { message: String(error?.message || error) });
  }
}

async function auditedXFetch(env, endpoint, init, audit) {
  const method = String(init?.method || "GET").toUpperCase();
  const requestPayloadSha256 = await sha256Hex(JSON.stringify(audit.requestShape || {}));
  const startedAt = Date.now();
  try {
    const response = await fetch(endpoint, init);
    const latencyMs = Date.now() - startedAt;
    await recordXApiCall(env, {
      endpointClass: new URL(endpoint).pathname,
      method,
      triggerType: audit.triggerType,
      outcome: response.ok ? "SUCCEEDED" : "HTTP_ERROR",
      responseStatus: response.status,
      latencyMs,
      providerRequestId: response.headers.get("x-request-id") || response.headers.get("x-transaction-id"),
      requestPayloadSha256,
      responsePayloadSha256: await responseShapeHash(response),
    });
    return response;
  } catch (error) {
    await recordXApiCall(env, {
      endpointClass: new URL(endpoint).pathname,
      method,
      triggerType: audit.triggerType,
      outcome: "NETWORK_ERROR",
      responseStatus: null,
      latencyMs: Date.now() - startedAt,
      providerRequestId: null,
      requestPayloadSha256,
      responsePayloadSha256: null,
    });
    throw error;
  }
}

export default {
  fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  },

  scheduled(controller, env, ctx) {
    if(env.BOARD_PASS_ENABLED==='true'&&env.BOARD_PASS_SERVICE)ctx.waitUntil(dispatchPass(env));
    ctx.waitUntil(Promise.all([dispatchDuePosts(controller.scheduledTime, env), dispatchCalendarX(controller.scheduledTime, env), deliverPendingLeadEmails(env), deliverPendingFreePickEmails(env), dispatchSocialEmails(env, socialEmailHelpers())]));
    ctx.waitUntil(runWarRoomRequests(env, controller.scheduledTime).catch(error => console.error('War Room requests unavailable:', error.message)));
    ctx.waitUntil(runWarRoomJobs(env, controller.scheduledTime).catch(error => console.error('War Room jobs unavailable:', error.message)));
    ctx.waitUntil(runWarRoomBriefing(env, controller.scheduledTime).catch(error => console.error('War Room briefing unavailable:', error.message)));
    ctx.waitUntil(refreshDueCollege(env, new Date(controller.scheduledTime))
      .then(receipt => {
        if (!['key_missing', 'not_due'].includes(receipt.status) &&
            receipt.refreshed.some(row => !row.cached || row.error))
          console.log('College Trends refresh:', JSON.stringify(receipt));
      }).catch(error => console.error('College Trends refresh held:', error.message)));
  },
};

// Disabled until the consent, suppression, pass issuance and delivery service is connected.
async function dispatchPass(env){
  const now=Date.now();
  const {results}=await env.DB.prepare('SELECT * FROM board_pass WHERE due<=? AND stage<3 ORDER BY due LIMIT 15').bind(now).all();
  for(const row of results){
    const response=await env.BOARD_PASS_SERVICE.fetch('https://internal/deliver',{method:'POST',headers:{'content-type':'application/json','idempotency-key':row.id+'-'+row.stage},body:JSON.stringify({
      contact:row.contact,channel:row.channel,consent:row.created,template:['short_board_and_day_access','verified_recap','monthly_invitation'][row.stage]
    })});
    if(!response.ok)continue;
    await env.DB.prepare('UPDATE board_pass SET stage=stage+1,due=? WHERE id=? AND stage=?').bind(row.created+[2,5,6][row.stage]*86400000,row.id,row.stage).run();
  }
}

async function handleRequest(request, env, ctx) {
  const url = new URL(request.url);
  if(url.pathname==='/api/board-pass'){
    const headers=leadCors(request);
    if(!headers)return json({},403);
    const enabled=env.BOARD_PASS_ENABLED==='true'&&!!env.BOARD_PASS_SERVICE&&!!env.DB&&!!env.BOARD_PASS_LIMIT;
    if(request.method==='GET')return json({enabled},200,{...headers,'cache-control':'no-store'});
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(!enabled||request.method!=='POST')return json({},403,headers);
    if(!(await env.BOARD_PASS_LIMIT.limit({key:request.headers.get('cf-connecting-ip')||'unknown'})).success)return json({},429,headers);
    if(Number(request.headers.get('content-length')||0)>2048)return json({},413,headers);
    const input=await request.json().catch(()=>null);
    if(input?.consent!==true||input.age!==true||typeof input.contact!=='string'||input.contact.length>254)return json({},400,headers);
    const {channel}=input,contact=input.contact.trim().toLowerCase();
    if(!(channel==='sms'?/^\+1\d{10}$/.test(contact):channel==='email'&&/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact)))return json({},400,headers);
    const now=Date.now();
    await env.DB.prepare('INSERT OR IGNORE INTO board_pass(id,channel,contact,created,due,stage,consent_version) VALUES (?,?,?,?,?,0,?)').bind(crypto.randomUUID(),channel,contact,now,now,'pass-v1').run();
    return json({accepted:true},202,headers);
  }
  if (["/api/email/subscribe", "/api/free-pick/unlock", "/api/free-pick/track"].includes(url.pathname) && request.method === "OPTIONS") {
    const headers = leadCors(request);
    return new Response(null, { status: headers ? 204 : 403, headers: headers || undefined });
  }
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) });
  if (url.pathname === "/health") {
    return json({ service: "bettinghub-publisher", status: "ready", xConnected: await hasXConnection(env), freePickReady: hasFreePickStore(env), socialEmailReady: Boolean(env.RESEND_API_KEY && env.RECAP_NOTIFICATION_RECIPIENT === 'kobedirwin@gmail.com') });
  }
  if (url.pathname === "/api/email/subscribe" && request.method === "POST") return subscribeEmail(request, env, ctx);
  if (url.pathname === "/api/admin/email-stats" && request.method === "GET") return emailStats(request, env);
  if (url.pathname === "/api/admin/war-room" && request.method === "GET") return warRoomSnapshot(request, env);
  if (url.pathname === "/api/admin/war-room/request" && request.method === "POST") return submitWarRoomRequest(request, env, ctx);
  if (url.pathname === "/api/ops/war-room/agent-report" && request.method === "POST") return receiveWarRoomAgentReport(request, env);
  if (url.pathname.startsWith('/api/admin/road-to-truck/')) {
    if (!await hasBearer(request, env.ROAD_TO_TRUCK_SECRET)) return json({ error: 'Unauthorized' }, 401);
    return roadToTruck(request, env, { postX: (text, parent, image) => postRoadToTruckX(text, parent, image, env) });
  }
  if (url.pathname === '/api/truck/wall' || url.pathname.startsWith('/api/admin/truck/'))
    return nameWall(request, env);
  if (url.pathname === "/api/email/unsubscribe" && request.method === "GET") return unsubscribeEmail(url, env);
  if (url.pathname === "/api/free-pick/gate" && request.method === "GET") return getFreePickGate(request, env);
  if (url.pathname === "/api/free-pick/gate" && request.method === "PUT") return putFreePickGate(request, env);
  if (url.pathname === "/api/free-pick/unlock" && request.method === "POST") return unlockFreePick(request, env, ctx);
  if (url.pathname === "/api/free-pick/track" && request.method === "POST") return trackFreePickGate(request, env);
  if (url.pathname === START_PATH) {
    if (!await hasBearer(request, env.QUEUE_INGEST_SECRET)) return json({ error: "Unauthorized" }, 401);
    return beginXAuthorization(url, env);
  }
  if (url.pathname === CALLBACK_PATH) return completeXAuthorization(url, env);
  if (url.pathname === "/api/queue/x" && request.method === "POST") return enqueueXPost(request, env);
  if (url.pathname === "/api/queue/x" && request.method === "GET") return listRecentPosts(request, env);
  if (url.pathname === "/api/calendar/approved" && request.method === "POST") return enqueueCalendarPost(request, env);
  if (url.pathname === "/api/calendar/approved" && request.method === "GET") return listCalendarPosts(request, env);
  if (url.pathname === "/api/calendar/caption" && request.method === "PATCH") return editCalendarCaption(request, env);
  if (/^\/media\/calendar\/cal-\d{8}-[a-z0-9]{7}\/[^/]+\.jpg$/.test(url.pathname) && request.method === "GET") return getCalendarImage(request, env);
  if (url.pathname === "/api/queue/x/parent" && request.method === "GET") return getFreePickXParent(request, env);
  if (url.pathname === "/api/queue/daily-picks" && request.method === "POST") return enqueueDailyPick(request, env);
  if (url.pathname === "/api/queue/daily-picks" && request.method === "GET") return listDailyPicks(request, env);
  if (url.pathname === "/api/queue/daily-picks/deliver" && request.method === "POST") return markDailyPickDelivered(request, env);
  if (url.pathname === "/api/queue/trends" && request.method === "POST") return enqueueTrendEmail(request, env);
  if (url.pathname === "/api/queue/trends" && request.method === "GET") return listTrendEmails(request, env);
  if (url.pathname === "/api/queue/trends/deliver" && request.method === "POST") return markTrendEmailDelivered(request, env);
  const optionalBdl = /^\/api\/trends\/bdl\/(nhl|mlb|epl|mls|ucl)\/(status|schedule|players|gameStats|injuries)$/.exec(url.pathname);
  if (optionalBdl && request.method === 'GET') {
    if (!await hasBearer(request, env.TRENDS_QUEUE_SECRET)) return json({ error: 'Unauthorized' }, 401);
    const [, sport, resource] = optionalBdl;
    const provider = createOptionalBdlProvider(sport, { env });
    if (resource === 'status') return json(provider.status());
    if (!provider.status().enabled) return json({ error: 'Provider disabled' }, 503);
    if (!provider.status().keyConfigured) return json({ error: 'Provider key missing' }, 503);
    const query = {};
    for (const [name, value] of url.searchParams) {
      if (query[name] === undefined) query[name] = value;
      else if (Array.isArray(query[name])) query[name].push(value);
      else query[name] = [query[name], value];
    }
    try { return json(await provider.read(resource, query)); }
    catch (error) { return json({ error: error.message }, 400); }
  }
  if (url.pathname === "/api/trends/college/status" && request.method === "GET") {
    if (!await collegeReadAllowed(request, env)) return json({ error: 'Unauthorized' }, 401);
    return json(await collegeStatus(env));
  }
  if (url.pathname === "/api/trends/college/logs" && request.method === "GET") {
    if (!await collegeReadAllowed(request, env)) return json({ error: 'Unauthorized' }, 401);
    if (!env.CFBD_API_KEY) return json({ error: 'College data coming soon' }, 503);
    try { return json({ logs: await collegeLogs(env, url.searchParams.get('sport'), url.searchParams.get('player')) }); }
    catch (error) { return json({ error: error.message }, 400); }
  }
  if (url.pathname === "/api/trends/college/team" && request.method === "GET") {
    if (!await collegeReadAllowed(request, env)) return json({ error: 'Unauthorized' }, 401);
    if (!env.CFBD_API_KEY) return json({ error: 'College data coming soon' }, 503);
    try { return json({ logs: await collegeTeamLogs(env, url.searchParams.get('sport'), url.searchParams.get('team')) }); }
    catch (error) { return json({ error: error.message }, 400); }
  }
  if (url.pathname === "/api/trends/college/teams" && request.method === "GET") {
    if (!await collegeReadAllowed(request, env)) return json({ error: 'Unauthorized' }, 401);
    if (!env.CFBD_API_KEY) return json({ error: 'College data coming soon' }, 503);
    try { return json({ teams: await collegeTeams(env, url.searchParams.get('sport')) }); }
    catch (error) { return json({ error: error.message }, 400); }
  }
  if (url.pathname === "/api/trends/college/upstream-status" && request.method === "GET") {
    if (!await hasBearer(request, env.TRENDS_QUEUE_SECRET)) return json({ error: 'Unauthorized' }, 401);
    try { return json(await collegeUpstreamStatus(env)); }
    catch (error) { return json({ error: error.message }, 503); }
  }
  if (url.pathname === "/api/trends/college/refresh" && request.method === "POST") {
    if (!await hasBearer(request, env.TRENDS_QUEUE_SECRET)) return json({ error: 'Unauthorized' }, 401);
    try {
      const input = await request.json();
      return json(await refreshCollegeDay(env, input.sport, input.date));
    } catch (error) { return json({ error: error.message }, 400); }
  }
  if (url.pathname === "/api/queue/recap-notifications" && request.method === "POST") return enqueueRecapNotification(request, env);
  if (url.pathname === "/api/queue/recap-notifications" && request.method === "GET") return listRecapNotifications(request, env);
  if (url.pathname === "/api/queue/recap-notifications/deliver" && request.method === "POST") return markRecapNotificationDelivered(request, env);
  if (url.pathname === "/api/free-pick/current" && request.method === "GET") return getCurrentFreePick(request, env);
  if (url.pathname === "/api/free-pick/results" && request.method === "GET") return getFreePickResults(request, env);
  if (url.pathname === "/api/free-pick/results" && request.method === "PUT") return putFreePickResults(request, env);
  if (url.pathname === "/api/free-pick/result-story" && request.method === "POST") return enqueueResultStory(request, env);
  if (url.pathname === "/api/free-pick/result-story" && request.method === "GET") return resultStoryStatus(request, env);
  if (/^\/media\/free-pick\/result-story\/[A-Za-z0-9_-]{4,160}\/[a-f0-9]{64}\.jpg$/.test(url.pathname) && request.method === "GET") return getResultStoryImage(request, env);
  if (url.pathname === "/api/results" && request.method === "GET") return getPublicResults(request, env);
  if (url.pathname === "/api/results" && request.method === "PUT") return putPublicResults(request, env);
  if (url.pathname === "/api/vip-preview/current" && request.method === "GET") return getVipPreview(request, env);
  if (url.pathname === "/api/vip-preview/current" && request.method === "PUT") return putVipPreview(request, env);
  if (url.pathname === "/media/free-pick/current" && request.method === "GET") return getCurrentFreePickImage(request, env);
  if (url.pathname.startsWith("/media/free-pick/story/") && request.method === "GET") return getFreePickStory(request, env);
  if (url.pathname.startsWith("/media/free-pick/reel/") && request.method === "GET") return getFreePickReel(request, env);
  if (url.pathname === "/api/free-pick/social-email" && request.method === "POST") return enqueueSocialEmail(request, env, socialEmailHelpers());
  if (url.pathname === "/api/free-pick/publish" && request.method === "POST") return publishFreePick(request, env, ctx);
  return new Response("Not found", { status: 404 });
}

const LEAD_ORIGIN = "https://kobesbettinghub.com";

async function ensureEmailSubscribers(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS email_subscribers (
      email TEXT PRIMARY KEY,
      unsubscribe_token TEXT NOT NULL UNIQUE,
      subscribed INTEGER NOT NULL DEFAULT 1,
      consent_at TEXT NOT NULL,
      welcome_status TEXT NOT NULL DEFAULT 'pending',
      welcome_sent_at TEXT
    )`),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_email_subscribers_pending ON email_subscribers (welcome_status, subscribed, consent_at)"),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS email_subscriber_tags (
      email TEXT NOT NULL, tag TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'direct', first_name TEXT,
      created_at TEXT NOT NULL, PRIMARY KEY (email, tag)
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS free_pick_email_outbox (
      id TEXT PRIMARY KEY, email TEXT NOT NULL, pick_json TEXT NOT NULL, unsubscribe_token TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, sent_at TEXT
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS free_pick_email_receipts (
      outbox_id TEXT PRIMARY KEY, provider_message_id TEXT, accepted_at TEXT NOT NULL, offer_kind TEXT NOT NULL
    )`),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_free_pick_email_outbox_pending ON free_pick_email_outbox (status, created_at)"),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS free_pick_unlock_events (
      id TEXT PRIMARY KEY, source TEXT NOT NULL, has_pick INTEGER NOT NULL, occurred_at TEXT NOT NULL
    )`)
  ]);
}

async function emailStats(request, env) {
  if (!await hasBearer(request, env.DASHBOARD_STATS_SECRET)) return json({ error: 'Unauthorized' }, 401);
  const url = new URL(request.url);
  const start = url.searchParams.get('start') || '1970-01-01T00:00:00.000Z';
  const end = url.searchParams.get('end') || new Date().toISOString();
  if (![start, end].every(value => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value) && Number.isFinite(Date.parse(value))) || start >= end) {
    return json({ error: 'Invalid date range' }, 400);
  }
  await ensureEmailSubscribers(env);
  const [active, optedIn, unlocks, withPick, delivered, pending] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) AS count FROM email_subscribers WHERE subscribed = 1').first(),
    env.DB.prepare('SELECT COUNT(*) AS count FROM email_subscribers WHERE subscribed = 1 AND consent_at >= ? AND consent_at < ?').bind(start, end).first(),
    env.DB.prepare('SELECT COUNT(*) AS count FROM free_pick_unlock_events WHERE occurred_at >= ? AND occurred_at < ?').bind(start, end).first(),
    env.DB.prepare('SELECT COUNT(*) AS count FROM free_pick_unlock_events WHERE has_pick = 1 AND occurred_at >= ? AND occurred_at < ?').bind(start, end).first(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM free_pick_email_outbox WHERE status = 'sent' AND sent_at >= ? AND sent_at < ?").bind(start, end).first(),
    env.DB.prepare("SELECT COUNT(*) AS count FROM free_pick_email_outbox WHERE status IN ('pending', 'sending')").first(),
  ]);
  return json({ activeSubscribers: Number(active?.count || 0), optIns: Number(optedIn?.count || 0),
    unlocks: Number(unlocks?.count || 0), unlocksWithPick: Number(withPick?.count || 0),
    pickEmailsSent: Number(delivered?.count || 0), pickEmailsPending: Number(pending?.count || 0) }, 200,
    { 'cache-control': 'no-store' });
}

async function warRoomSnapshot(request, env) {
  if (!await hasBearer(request, env.DASHBOARD_STATS_SECRET)) return json({ error: 'Unauthorized' }, 401);
  if (!env.DB) return json({ error: 'Operations data unavailable' }, 503);
  const read = async (sql) => {
    try { return { status: 'available', rows: (await env.DB.prepare(sql).all()).results }; }
    catch { return { status: 'unavailable', rows: [] }; }
  };
  const [calendar, xPosts, reels, resultStories, truck] = await Promise.all([
    read(`SELECT id, created_at AS createdAt, scheduled_at AS scheduledAt, x_state AS xState, x_post_id AS xPostId,
      x_error IS NOT NULL AS xHasError, ig_state AS igState, ig_media_id AS igMediaId,
      ig_error IS NOT NULL AS igHasError
      FROM calendar_posts ORDER BY scheduled_at DESC LIMIT 30`),
    read(`SELECT id, created_at AS createdAt, scheduled_at AS scheduledAt, status, published_at AS publishedAt,
      x_post_id AS xPostId, last_error IS NOT NULL AS hasError FROM approved_posts ORDER BY created_at DESC LIMIT 30`),
    read(`SELECT pick_id AS pickId, operating_date AS operatingDate, state,
      attempted_at AS attemptedAt, published_at AS publishedAt, last_error IS NOT NULL AS hasError
      FROM instagram_reel_deliveries ORDER BY operating_date DESC LIMIT 30`),
    read(`SELECT pick_id AS pickId, state, created_at AS createdAt, published_at AS publishedAt,
      last_error IS NOT NULL AS hasError FROM instagram_result_stories ORDER BY created_at DESC LIMIT 20`),
    read(`SELECT id, platform, status, claimed_at AS claimedAt, posted_at AS postedAt,
      post_id AS postId FROM posted_log ORDER BY claimed_at DESC LIMIT 20`),
  ]);
  const agents = await read(`SELECT agent, status, area, summary, occurred_at AS occurredAt
    FROM war_room_agent_reports WHERE agent = 'cmo' AND occurred_at >= datetime('now', '-2 days')
    ORDER BY occurred_at DESC LIMIT 30`);
  const briefings = await read(`SELECT day, status, summary, started_at AS startedAt, finished_at AS finishedAt
    FROM war_room_briefings ORDER BY day DESC LIMIT 7`);
  const jobs = await read(`SELECT id, workflow, department, operating_day AS operatingDay, status, summary,
    created_at AS createdAt, started_at AS startedAt, finished_at AS finishedAt
    FROM war_room_jobs ORDER BY created_at DESC LIMIT 30`);
  const requests = await read(`SELECT id, workflow, department, status, summary, created_at AS createdAt,
    started_at AS startedAt, finished_at AS finishedAt FROM war_room_requests ORDER BY created_at DESC LIMIT 30`);
  const delegations = await read(`SELECT parent_id AS parentId, workflow, department, status, summary,
    started_at AS startedAt, finished_at AS finishedAt FROM war_room_delegations ORDER BY started_at DESC LIMIT 90`);
  return json({ observedAt: new Date().toISOString(), calendar, xPosts, reels, resultStories, truck, agents, briefings, jobs, requests, delegations }, 200,
    { 'cache-control': 'no-store' });
}

async function submitWarRoomRequest(request, env, ctx) {
  if (!await hasBearer(request, env.WAR_ROOM_TASK_SECRET)) return json({ error: 'Unauthorized' }, 401);
  if (!env.DB) return json({ error: 'Operations data unavailable' }, 503);
  let input;
  try {
    if (Number(request.headers.get('content-length') || 0) > 1024) return json({ error: 'Request too large' }, 413);
    const reader = request.body?.getReader();
    if (!reader) return json({ error: 'Invalid request' }, 400);
    const chunks = []; let size = 0;
    for (;;) { const {done,value} = await reader.read(); if (done) break; size += value.byteLength;
      if (size > 1024) { await reader.cancel(); return json({ error: 'Request too large' }, 413); } chunks.push(value); }
    const data = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.length; }
    input = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));
  } catch { return json({ error: 'Invalid request' }, 400); }
  try {
    const result = await enqueueWarRoomRequest(env.DB,input);
    if (result.status === 'queued' && ctx?.waitUntil) {
      ctx.waitUntil(runWarRoomRequests(env,Date.now(),String(input.requestId).toLowerCase())
        .catch(() => console.error('War Room request execution deferred')));
    }
    const code = ({invalid:400,conflict:409,full:429,queued:202,duplicate:200})[result.status];
    return json(result,code,{'cache-control':'no-store'});
  } catch { return json({ error: 'Request store unavailable' }, 503); }
}

async function receiveWarRoomAgentReport(request, env) {
  if (!await hasBearer(request, env.KBH_AGENT_REPORT_SECRET)) return json({ error: 'Unauthorized' }, 401);
  if (!env.DB) return json({ error: 'Operations data unavailable' }, 503);
  if (Number(request.headers.get('content-length') || 0) > 2048) return json({ error: 'Report too large' }, 413);
  let report;
  try {
    const reader = request.body?.getReader();
    if (!reader) throw new Error('Empty report');
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2048) { await reader.cancel(); return json({ error: 'Report too large' }, 413); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    report = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch { return json({ error: 'Invalid report' }, 400); }
  const eventId = String(report?.eventId || '');
  const summary = String(report?.summary || '').trim();
  const occurredAt = String(report?.occurredAt || '');
  const occurredTime = Date.parse(occurredAt);
  const area = String(report?.area || '');
  // Accept short KBH work updates only. The shared room must not ingest private
  // cross-venture transcripts, financial details, personal contact data, or secrets.
  if (report?.project !== 'kbh' || !/^[a-zA-Z0-9_-]{8,80}$/.test(eventId)
      || report?.agent !== 'cmo'
      || !['working', 'scheduled', 'completed', 'blocked'].includes(report?.status)
      || !['social', 'content', 'video', 'review', 'analytics', 'operations'].includes(area)
      || summary.length < 8 || summary.length > 240
      || /(?:https?:\/\/|\b(?:kaimaz|stripe|customer|password|token|secret)\b|\$\s*\d|[\w.+-]+@[\w.-]+\.[a-z]{2,})/i.test(summary)
      || !Number.isFinite(occurredTime) || occurredTime < Date.now() - 36 * 3600_000
      || occurredTime > Date.now() + 5 * 60_000)
    return json({ error: 'KBH-only status receipt required' }, 400);
  try {
    const result = await env.DB.prepare(`INSERT OR IGNORE INTO war_room_agent_reports
      (event_id, agent, status, area, summary, occurred_at, received_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(eventId, report.agent, report.status, area, summary, new Date(occurredTime).toISOString(), new Date().toISOString()).run();
    return json({ ok: true, accepted: Boolean(result.meta?.changes) }, 202, { 'cache-control': 'no-store' });
  } catch { return json({ error: 'Report store unavailable' }, 503); }
}

function leadCors(request) {
  const origin = request.headers.get("origin");
  if (origin !== LEAD_ORIGIN && origin !== "https://www.kobesbettinghub.com") return null;
  return { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "Content-Type", vary: "Origin" };
}

async function subscribeEmail(request, env, ctx) {
  const headers = leadCors(request);
  if (!headers) return json({ error: "This form is only available on the Hub website." }, 403);
  if (Number(request.headers.get("content-length") || 0) > 4096) return json({ error: "Request is too large." }, 413, headers);
  let data;
  try { data = await request.json(); } catch { return json({ error: "Invalid form data." }, 400, headers); }
  if (data.website) return json({ ok: true }, 200, headers);
  const email = String(data.email || "").trim().toLowerCase();
  const source = String(data.source || 'direct').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 60) || 'direct';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || data.consent !== true || data.legalAge !== true) {
    return json({ error: "Enter a valid email and confirm the two checkboxes." }, 400, headers);
  }
  const actor = request.headers.get("cf-connecting-ip") || "unknown";
  const rateKey = `email-signup:${await sha256Hex(actor)}`;
  if (env.FREE_PICK_KV && await env.FREE_PICK_KV.get(rateKey)) return json({ error: "Please wait before trying again." }, 429, headers);
  if (env.FREE_PICK_KV) await env.FREE_PICK_KV.put(rateKey, "1", { expirationTtl: 60 });
  await ensureEmailSubscribers(env);
  const pick = await todaysFreePick(env, new URL(request.url).origin);
  const existing = await env.DB.prepare("SELECT subscribed, unsubscribe_token, welcome_status FROM email_subscribers WHERE email = ?").bind(email).first();
  const now = new Date().toISOString();
  if (!existing) {
    await env.DB.prepare("INSERT INTO email_subscribers (email, unsubscribe_token, consent_at, welcome_status) VALUES (?, ?, ?, ?)")
      .bind(email, randomBase64Url(32), now, pick ? 'sent' : 'pending').run();
  } else if (!existing.subscribed) {
    await env.DB.prepare("UPDATE email_subscribers SET subscribed = 1, consent_at = ?, welcome_status = ? WHERE email = ?")
      .bind(now, pick ? 'sent' : 'pending', email).run();
  } else if (pick) {
    await env.DB.prepare("UPDATE email_subscribers SET welcome_status = 'sent' WHERE email = ? AND welcome_status = 'pending'").bind(email).run();
  }
  await env.DB.prepare(`INSERT INTO email_subscriber_tags (email, tag, source, created_at)
    VALUES (?, 'free-pick-subscriber', ?, ?) ON CONFLICT(email, tag) DO UPDATE SET source=excluded.source`)
    .bind(email, source, now).run();
  if (pick) {
    const token = existing?.unsubscribe_token || (await env.DB.prepare('SELECT unsubscribe_token FROM email_subscribers WHERE email = ?').bind(email).first()).unsubscribe_token;
    const id = await sha256Hex(`${email}:${pick.publishedDate}`);
    await env.DB.prepare(`INSERT OR IGNORE INTO free_pick_email_outbox (id, email, pick_json, unsubscribe_token, created_at)
      VALUES (?, ?, ?, ?, ?)`).bind(id, email, JSON.stringify(pick), token, now).run();
    if (ctx?.waitUntil) ctx.waitUntil(deliverPendingFreePickEmails(env, id));
  } else {
    try { await deliverPendingLeadEmails(env, email); } catch { /* The scheduled retry keeps the welcome queued. */ }
  }
  return json({ ok: true, message: pick ? "You're on the list. Check your inbox for today's free pick." : "You're on the list. Check your inbox for a welcome email." }, 200, headers);
}

async function sendLeadWelcome(env, row) {
  if (!env.RESEND_API_KEY) throw new Error("Email sender is not configured");
  const unsubscribeUrl = `https://bettinghub-publisher.kobedirwin.workers.dev/api/email/unsubscribe?token=${encodeURIComponent(row.unsubscribe_token)}`;
  const freePickSignup = Boolean(row.free_pick_subscriber);
  const body = {
    from: "Kobe's Betting Hub <support@kobesbettinghub.com>",
    to: [row.email],
    reply_to: "support@kobesbettinghub.com",
    subject: freePickSignup ? "You're on the free-pick list" : "You're on the Kobe's Betting Hub list",
    text: freePickSignup
      ? `You're on the Kobe's Betting Hub free-pick list. No free pick is posted today; we'll email the next one when it's published.\n\nJoin the free KBH Discord: ${DISCORD_INVITE_URL}\n\n${vipTrialEmailLines('free_pick_welcome').join('\n')}\n\nPicks vary and no outcome is guaranteed. 21+ where permitted. Wager responsibly.\n\nUnsubscribe: ${unsubscribeUrl}`
      : `Thanks for joining the Kobe's Betting Hub email list. Join the free Discord for approved free picks: ${DISCORD_INVITE_URL}\n\n${vipTrialEmailLines('email_welcome').join('\n')}\n\nPicks vary and no outcome is guaranteed. 21+ where permitted. Wager responsibly.\n\nUnsubscribe: ${unsubscribeUrl}`
  };
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": `kbh-lead-welcome-${await sha256Hex(row.email + row.consent_at)}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
  await env.DB.prepare("UPDATE email_subscribers SET welcome_status = 'sent', welcome_sent_at = ? WHERE email = ? AND subscribed = 1")
    .bind(new Date().toISOString(), row.email).run();
}

async function deliverPendingLeadEmails(env, onlyEmail = null) {
  if (!env.RESEND_API_KEY) return;
  await ensureEmailSubscribers(env);
  const query = onlyEmail
    ? env.DB.prepare("SELECT s.email, s.unsubscribe_token, s.consent_at, EXISTS(SELECT 1 FROM email_subscriber_tags t WHERE t.email = s.email AND t.tag = 'free-pick-subscriber') AS free_pick_subscriber FROM email_subscribers s WHERE s.email = ? AND s.subscribed = 1 AND s.welcome_status = 'pending' LIMIT 1").bind(onlyEmail)
    : env.DB.prepare("SELECT s.email, s.unsubscribe_token, s.consent_at, EXISTS(SELECT 1 FROM email_subscriber_tags t WHERE t.email = s.email AND t.tag = 'free-pick-subscriber') AS free_pick_subscriber FROM email_subscribers s WHERE s.subscribed = 1 AND s.welcome_status = 'pending' ORDER BY s.consent_at LIMIT 10");
  const { results } = await query.all();
  for (const row of results) {
    try { await sendLeadWelcome(env, row); } catch (error) { console.error("Lead welcome delivery deferred", error?.message); }
  }
}

async function unsubscribeEmail(url, env) {
  const token = url.searchParams.get("token") || "";
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(token)) return html("Invalid unsubscribe link.", 400);
  await ensureEmailSubscribers(env);
  await env.DB.prepare("UPDATE email_subscribers SET subscribed = 0 WHERE unsubscribe_token = ?").bind(token).run();
  return html("You are unsubscribed from Kobe's Betting Hub emails.");
}

async function freePickGateEnabled(env) {
  return (await env.FREE_PICK_KV?.get(FREE_PICK_GATE_KEY)) === 'on';
}

async function todaysFreePick(env, origin) {
  const date = phoenixDate();
  const stateText = await env.FREE_PICK_KV?.get(FREE_PICK_DAY_STATE_KEY);
  let state;
  try { state = JSON.parse(stateText || 'null'); } catch { state = null; }
  if (state?.date === date && state?.status === 'no_pick') return null;
  const pick = await readFreePick(env);
  return pick?.publishedDate === date ? publicFreePick(pick, origin) : null;
}

async function getFreePickGate(request, env) {
  const headers = corsHeaders(request);
  headers.set('cache-control', 'no-store');
  const enabled = await freePickGateEnabled(env);
  const pick = await todaysFreePick(env, new URL(request.url).origin);
  return json({ enabled, date: phoenixDate(), hasPick: Boolean(pick) }, 200, headers);
}

async function putFreePickGate(request, env) {
  if (!await hasBearer(request, env.FREE_PICK_SITE_PUBLISH_SECRET)) return json({ error: 'Unauthorized' }, 401);
  let data;
  try { data = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  if (typeof data.enabled !== 'boolean') return json({ error: 'enabled must be true or false' }, 400);
  if (data.dayStatus != null && !['published', 'no_pick'].includes(data.dayStatus)) return json({ error: 'Invalid dayStatus' }, 400);
  await env.FREE_PICK_KV.put(FREE_PICK_GATE_KEY, data.enabled ? 'on' : 'off');
  if (data.dayStatus) await env.FREE_PICK_KV.put(FREE_PICK_DAY_STATE_KEY, JSON.stringify({ date: phoenixDate(), status: data.dayStatus }));
  return json({ enabled: data.enabled, dayStatus: data.dayStatus || null, date: phoenixDate() });
}

async function unlockFreePick(request, env, ctx) {
  const headers = leadCors(request);
  if (!headers) return json({ error: 'This form is only available on the Hub website.' }, 403);
  if (Number(request.headers.get('content-length') || 0) > 4096) return json({ error: 'Request is too large.' }, 413, headers);
  let data;
  try { data = await request.json(); } catch { return json({ error: 'Invalid form data.' }, 400, headers); }
  const email = String(data.email || '').trim().toLowerCase();
  const firstName = String(data.firstName || '').trim().slice(0, 80);
  const source = String(data.source || 'direct').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 60) || 'direct';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      (firstName && !/^[\p{L}\p{M} .'-]+$/u.test(firstName)) || data.legalAge !== true || data.consent !== true) {
    return json({ error: 'Enter a valid email and confirm you meet the age and email terms.' }, 400, headers);
  }
  if (data.website) return json({ ok: true, hasPick: false, message: 'Thanks.' }, 200, headers);
  if (!await freePickGateEnabled(env)) return json({ error: 'The email gate is currently off. Refresh this page.' }, 409, headers);
  const actor = request.headers.get('cf-connecting-ip') || 'unknown';
  const rateKey = `free-pick-unlock:${await sha256Hex(`${actor}:${email}`)}`;
  const actorKey = `free-pick-actor:${await sha256Hex(actor)}`;
  if (await env.FREE_PICK_KV.get(rateKey) || await env.FREE_PICK_KV.get(actorKey)) return json({ error: 'Please wait before requesting another pick.' }, 429, headers);
  await env.FREE_PICK_KV.put(rateKey, '1', { expirationTtl: 60 });
  await env.FREE_PICK_KV.put(actorKey, '1', { expirationTtl: 60 });
  const pick = await todaysFreePick(env, new URL(request.url).origin);
  await ensureEmailSubscribers(env);
  const now = new Date().toISOString();
  const existing = await env.DB.prepare('SELECT subscribed, unsubscribe_token FROM email_subscribers WHERE email = ?').bind(email).first();
  if (!existing) {
    await env.DB.prepare('INSERT INTO email_subscribers (email, unsubscribe_token, consent_at, welcome_status) VALUES (?, ?, ?, ?)')
      .bind(email, randomBase64Url(32), now, pick ? 'sent' : 'pending').run();
  } else if (!existing.subscribed) {
    await env.DB.prepare('UPDATE email_subscribers SET subscribed = 1, consent_at = ?, welcome_status = ? WHERE email = ?')
      .bind(now, pick ? 'sent' : 'pending', email).run();
  } else if (pick) {
    await env.DB.prepare("UPDATE email_subscribers SET welcome_status = 'sent' WHERE email = ? AND welcome_status = 'pending'").bind(email).run();
  }
  await env.DB.prepare(`INSERT INTO email_subscriber_tags (email, tag, source, first_name, created_at)
    VALUES (?, 'free-pick-subscriber', ?, ?, ?) ON CONFLICT(email, tag) DO UPDATE SET source=excluded.source, first_name=excluded.first_name`)
    .bind(email, source, firstName || null, now).run();
  if (pick) {
    const token = existing?.unsubscribe_token || (await env.DB.prepare('SELECT unsubscribe_token FROM email_subscribers WHERE email = ?').bind(email).first()).unsubscribe_token;
    const id = await sha256Hex(`${email}:${pick.publishedDate}`);
    await env.DB.prepare(`INSERT OR IGNORE INTO free_pick_email_outbox (id, email, pick_json, unsubscribe_token, created_at)
      VALUES (?, ?, ?, ?, ?)`).bind(id, email, JSON.stringify(pick), token, now).run();
    if (ctx?.waitUntil) ctx.waitUntil(deliverPendingFreePickEmails(env, id));
  } else if (ctx?.waitUntil) {
    ctx.waitUntil(deliverPendingLeadEmails(env, email));
  }
  await env.DB.prepare('INSERT INTO free_pick_unlock_events (id, source, has_pick, occurred_at) VALUES (?, ?, ?, ?)')
    .bind(crypto.randomUUID(), source, pick ? 1 : 0, now).run();
  headers['cache-control'] = 'no-store';
  return json({ ok: true, hasPick: Boolean(pick), pick, message: pick ? 'Unlocked. We’re sending the same pick to your email.' : 'You’re on the list. There is no free pick today.' }, 200, headers);
}

function vipTrialEmailLines(campaign) {
  const url = new URL('https://kobesbettinghub.com/join');
  url.searchParams.set('utm_source', 'kbh_email');
  url.searchParams.set('utm_medium', 'email');
  url.searchParams.set('utm_campaign', campaign);
  url.searchParams.set('utm_content', 'vip_trial');
  return [
    'Want the full VIP board? Try Kobe’s Betting Hub free for 2 days.',
    'Expert plays, detailed write-ups and Discord access in one membership.',
    `Start your 2-day VIP trial: ${url.href}`,
    '$0 today, then $32.99/month until canceled. Cancel before the trial ends to avoid the first charge.',
  ];
}

function freePickEmailLines(pick, unsubscribeUrl) {
  const details = pick.details || {};
  let selection = String(details.selection || details.pick || 'Approved free pick').trim();
  const line = String(details.line || '').trim();
  if (line && !selection.includes(line)) selection += ` ${line}`;
  const extra = [details.odds ? `(${details.odds})` : '', details.units ? `${details.units}u` : ''].filter(Boolean).join(' ');
  const reasons = String(details.reason || '').split(/\s*[•●]\s*|\r?\n+/)
    .map(point => point.replace(/^\s*(?:\d+[.)]\s+|[-–]\s+)/, '').trim()).filter(Boolean);
  return [
    `Today's free pick — ${pick.publishedDate} (MST)`, '',
    selection,
    [details.sport, details.event].filter(Boolean).join(' - '),
    ...(extra ? [extra] : []), '',
    ...reasons.map((point, index) => `${index + 1}. ${point}`), '',
    ...(pick.imageUrl ? [`View the approved pick card: ${pick.imageUrl}`, ''] : []),
    `Join the free KBH Discord: ${DISCORD_INVITE_URL}`, '',
    ...vipTrialEmailLines('daily_free_pick'), '',
    'Picks vary and no outcome is guaranteed. 21+ where permitted. Wager responsibly.', '',
    `Unsubscribe: ${unsubscribeUrl}`,
  ];
}

async function deliverPendingFreePickEmails(env, onlyId = null) {
  if (!env.RESEND_API_KEY || !env.DB) return;
  await ensureEmailSubscribers(env);
  await env.DB.prepare("UPDATE free_pick_email_outbox SET status = 'pending' WHERE status = 'sending' AND created_at < ?")
    .bind(new Date(Date.now() - 5 * 60 * 1000).toISOString()).run();
  const query = onlyId
    ? env.DB.prepare("SELECT * FROM free_pick_email_outbox WHERE id = ? AND status = 'pending' LIMIT 1").bind(onlyId)
    : env.DB.prepare("SELECT * FROM free_pick_email_outbox WHERE status = 'pending' ORDER BY created_at LIMIT 10");
  const { results } = await query.all();
  for (const row of results) {
    const claim = await env.DB.prepare("UPDATE free_pick_email_outbox SET status = 'sending', attempts = attempts + 1 WHERE id = ? AND status = 'pending'").bind(row.id).run();
    if (!claim.meta?.changes) continue;
    try {
      const subscriber = await env.DB.prepare('SELECT subscribed FROM email_subscribers WHERE email = ?').bind(row.email).first();
      if (!subscriber?.subscribed) {
        await env.DB.prepare("UPDATE free_pick_email_outbox SET status = 'skipped' WHERE id = ?").bind(row.id).run();
        continue;
      }
      const pick = JSON.parse(row.pick_json);
      const details = pick.details || {};
      const unsubscribeUrl = `https://bettinghub-publisher.kobedirwin.workers.dev/api/email/unsubscribe?token=${encodeURIComponent(row.unsubscribe_token)}`;
      // Promotion-only follow-ups were approved for the retired $5 deal.
      if (pick.promotionOnly) {
        await env.DB.prepare("UPDATE free_pick_email_outbox SET status = 'skipped' WHERE id = ?").bind(row.id).run();
        continue;
      }
      const lines = freePickEmailLines(pick, unsubscribeUrl);
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `kbh-free-pick-${row.id}` },
        body: JSON.stringify({ from: "Kobe's Betting Hub <support@kobesbettinghub.com>", to: [row.email], reply_to: 'support@kobesbettinghub.com', subject: `Today's free pick — ${pick.publishedDate}`, text: lines.join('\n') }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error(`Resend returned ${response.status}`);
      const receipt = await response.json();
      await env.DB.prepare('INSERT OR IGNORE INTO free_pick_email_receipts (outbox_id, provider_message_id, accepted_at, offer_kind) VALUES (?, ?, ?, ?)')
        .bind(row.id, receipt.id || null, new Date().toISOString(), 'current_membership').run();
      await env.DB.prepare("UPDATE free_pick_email_outbox SET status = 'sent', sent_at = ? WHERE id = ?").bind(new Date().toISOString(), row.id).run();
    } catch (error) {
      console.error('Free pick email deferred', { id: row.id, message: String(error?.message || error) });
      await env.DB.prepare("UPDATE free_pick_email_outbox SET status = 'pending' WHERE id = ?").bind(row.id).run();
    }
  }
}

async function trackFreePickGate(request, env) {
  const headers = leadCors(request);
  if (!headers) return json({ error: 'Forbidden' }, 403);
  if (Number(request.headers.get('content-length') || 0) > 1024) return json({ error: 'Too large' }, 413, headers);
  let data;
  try { data = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400, headers); }
  if (!['form_view', 'submit_success', 'pick_revealed', 'cta_click'].includes(data.event) ||
      !/^[0-9a-f-]{36}$/i.test(data.sessionId || '') ||
      !['home', 'free-pick'].includes(data.page)) return json({ error: 'Invalid event' }, 400, headers);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS free_pick_gate_events (
    id TEXT PRIMARY KEY, event TEXT NOT NULL, session_id TEXT NOT NULL, page TEXT NOT NULL,
    source TEXT NOT NULL, occurred_at TEXT NOT NULL
  )`).run();
  await env.DB.prepare('INSERT INTO free_pick_gate_events (id, event, session_id, page, source, occurred_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), data.event, data.sessionId, data.page, String(data.source || 'direct').replace(/[^a-z0-9_-]/gi, '').slice(0, 60), new Date().toISOString()).run();
  return json({ ok: true }, 200, headers);
}

const VIP_PREVIEW_KEY = 'vip-preview/current.json';
const VIP_TOPICS = new Set(['Usage and opportunity', 'Recent production', 'Matchup context', 'Availability context']);
const VIP_SPORTS = new Map([['football', '🏈'], ['baseball', '⚾'], ['basketball', '🏀'], ['hockey', '🏒'], ['soccer', '⚽'], ['sports', '🎯']]);
const VIP_STAT_PATTERNS = [
  /^Backup quarterback noted in the matchup$/,
  /^Writeup considers a run-heavy game plan$/,
  /^\d{1,2} (?:targets|carries|receptions|attempts) across the cited weeks$/,
  /^\d{1,2}\/\d{1,2} in (?:the cited sample|the stated matchup sample|the stated lineup condition|recent home games|recent away games|recent games)$/,
  /^\d{1,2} targets in the cited game$/,
  /^Recent yardage outputs: \d{1,3} and \d{1,3}$/,
  /^\d{1,2} (?:targets|carries|receptions|attempts) in the cited sample$/,
  /^\d{1,3}(?:\.\d+)? (?:receiving|rushing|passing) yards per game in the cited sample$/,
  /^\d{1,2} targets and \d{1,2} catches across two cited games$/,
  /^\d{1,3} receiving yards and \d{1,2} targets in the cited game$/
];

async function putVipPreview(request, env) {
  if (!await hasBearer(request, env.FREE_PICK_SITE_PUBLISH_SECRET)) return json({ error: 'Unauthorized' }, 401);
  if (!env.FREE_PICK_KV) return json({ error: 'Preview storage is not configured' }, 503);
  let input;
  try { input = await request.json(); } catch { return json({ error: 'Expected JSON' }, 400); }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input?.date || '') || !Array.isArray(input?.previews) || input.previews.length > 40) {
    return json({ error: 'Invalid preview date or list' }, 400);
  }
  // Rebuild from a tiny allowlist. Numeric evidence must match a bot-generated
  // sentence template; never store source writeups, names, markets, lines, or odds.
  const previews = input.previews.map((item, index) => {
    const sport = VIP_SPORTS.has(item?.sport) ? item.sport : 'sports';
    const topics = Array.isArray(item?.topics) ? [...new Set(item.topics.filter(topic => VIP_TOPICS.has(topic)))].slice(0, 3) : [];
    const stats = Array.isArray(item?.stats) ? [...new Set(item.stats.filter(stat =>
      typeof stat === 'string' && VIP_STAT_PATTERNS.some(pattern => pattern.test(stat))))].slice(0, 3) : [];
    return { number: index + 1, sport, emoji: VIP_SPORTS.get(sport), topics, stats };
  });
  const board = { date: input.date, previews, updatedAt: new Date().toISOString() };
  await env.FREE_PICK_KV.put(VIP_PREVIEW_KEY, JSON.stringify(board));
  return json({ date: board.date, count: previews.length, status: 'updated' });
}

async function getVipPreview(request, env) {
  if (!env.FREE_PICK_KV) return json({ error: 'Preview storage is not configured' }, 503, corsHeaders(request));
  const stored = await env.FREE_PICK_KV.get(VIP_PREVIEW_KEY, 'text');
  let board;
  try { board = stored ? JSON.parse(stored) : null; } catch { board = null; }
  if (!board || board.date !== phoenixDate()) return json({ date: phoenixDate(), previews: [] }, 200, corsHeaders(request));
  return json(board, 200, corsHeaders(request));
}

// Kobe's existing Gmail automation uses this private queue.  It accepts only
// the approved mailbox and never posts to Discord itself; the Render bot must
// create a private approval card and Kobe must approve it before publication.
async function ensureTrendInbox(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS trend_email_inbox (
      id TEXT PRIMARY KEY,
      sender TEXT NOT NULL,
      league TEXT NOT NULL CHECK (league IN ('mlb', 'nfl')),
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      received_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'rejected')),
      delivered_at TEXT
    )`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_trend_email_inbox_pending ON trend_email_inbox (status, received_at)')
  ]);
}

function trendQueueAuthorized(request, env) {
  return hasBearer(request, env.TRENDS_QUEUE_SECRET);
}

function dailyPickQueueAuthorized(request, env) {
  return hasBearer(request, env.DAILY_PICKS_QUEUE_SECRET);
}

async function ensureDailyPickQueue(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS daily_picks (
      id TEXT PRIMARY KEY,
      operating_date TEXT NOT NULL,
      sport TEXT NOT NULL,
      event TEXT NOT NULL,
      market TEXT NOT NULL,
      selection TEXT NOT NULL,
      line_odds TEXT NOT NULL,
      units TEXT,
      reason TEXT,
      cta TEXT,
      source TEXT NOT NULL,
      approved_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'emailed')),
      created_at TEXT NOT NULL,
      delivered_at TEXT
    )`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_daily_picks_ready ON daily_picks (operating_date, status, created_at)')
  ]);
}

function dailyPickText(value, maximum = 1000) {
  return typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, maximum) : String(value ?? '').trim().slice(0, maximum);
}

async function enqueueDailyPick(request, env) {
  if (!await dailyPickQueueAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
  let input;
  try { input = await request.json(); } catch { return json({ error: 'Expected JSON' }, 400); }
  const id = dailyPickText(input.id, 160);
  const operatingDate = dailyPickText(input.operatingDate, 10);
  const required = { id, operatingDate, sport: dailyPickText(input.sport, 80), event: dailyPickText(input.event), market: dailyPickText(input.market), selection: dailyPickText(input.selection), lineOdds: dailyPickText(input.lineOdds, 160), source: dailyPickText(input.source, 160), approvedAt: dailyPickText(input.approvedAt, 40) };
  if (!/^[A-Za-z0-9_-]+$/.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(operatingDate) || !Number.isFinite(Date.parse(required.approvedAt)) || Object.values(required).some((value) => !value)) return json({ error: 'id, operatingDate, sport, event, market, selection, lineOdds, source, and valid approvedAt are required' }, 400);
  await ensureDailyPickQueue(env);
  const result = await env.DB.prepare(`INSERT INTO daily_picks (id, operating_date, sport, event, market, selection, line_odds, units, reason, cta, source, approved_at, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?) ON CONFLICT(id) DO NOTHING`).bind(id, operatingDate, required.sport, required.event, required.market, required.selection, required.lineOdds, dailyPickText(input.units, 40), dailyPickText(input.reason), dailyPickText(input.cta, 300), required.source, new Date(Date.parse(required.approvedAt)).toISOString(), new Date().toISOString()).run();
  return json({ id, status: result.meta.changes ? 'approved' : 'already_queued' }, result.meta.changes ? 201 : 200);
}

async function listDailyPicks(request, env) {
  if (!await dailyPickQueueAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
  await ensureDailyPickQueue(env);
  const date = dailyPickText(new URL(request.url).searchParams.get('date'), 10);
  const { results } = await env.DB.prepare(`SELECT id, operating_date AS operatingDate, sport, event, market, selection, line_odds AS lineOdds, units, reason, cta, source, approved_at AS approvedAt FROM daily_picks WHERE status = 'approved' AND operating_date = ? ORDER BY created_at ASC`).bind(date).all();
  return json({ picks: results });
}

async function markDailyPickDelivered(request, env) {
  if (!await dailyPickQueueAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
  let input;
  try { input = await request.json(); } catch { return json({ error: 'Expected JSON' }, 400); }
  const id = dailyPickText(input.id, 160);
  if (!id) return json({ error: 'id is required' }, 400);
  await ensureDailyPickQueue(env);
  const result = await env.DB.prepare(`UPDATE daily_picks SET status = 'emailed', delivered_at = ? WHERE id = ? AND status = 'approved'`).bind(new Date().toISOString(), id).run();
  return json({ id, status: result.meta.changes ? 'emailed' : 'already_emailed' });
}

function cleanTrendText(value, maximum) {
  return typeof value === 'string' ? value.replace(/\u0000/g, '').trim().slice(0, maximum) : '';
}

async function enqueueTrendEmail(request, env) {
  if (!await trendQueueAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
  let input;
  try { input = await request.json(); } catch { return json({ error: 'Expected JSON' }, 400); }
  const sender = cleanTrendText(input.sender, 254).toLowerCase();
  const allowedSender = cleanTrendText(env.TREND_INBOX_ALLOWED_SENDER, 254).toLowerCase();
  const league = cleanTrendText(input.league, 10).toLowerCase();
  const subject = cleanTrendText(input.subject, 500);
  const body = cleanTrendText(input.body, TREND_EMAIL_MAX_BYTES);
  const receivedAt = Date.parse(input.receivedAt);
  const id = cleanTrendText(input.id, 160);
  if (!allowedSender || sender !== allowedSender) return json({ error: 'Sender is not authorized for the Trends inbox' }, 403);
  if (!TREND_EMAIL_LEAGUES.has(league)) return json({ error: 'league must be mlb or nfl' }, 400);
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return json({ error: 'id is invalid' }, 400);
  if (!subject || !body) return json({ error: 'subject and body are required' }, 400);
  if (!Number.isFinite(receivedAt)) return json({ error: 'receivedAt must be an ISO-8601 date' }, 400);
  await ensureTrendInbox(env);
  const result = await env.DB.prepare(
    `INSERT INTO trend_email_inbox (id, sender, league, subject, body, received_at, status)
     VALUES (?, ?, ?, ?, ?, ?, 'pending') ON CONFLICT(id) DO NOTHING`
  ).bind(id, sender, league, subject, body, new Date(receivedAt).toISOString()).run();
  if (result.meta.changes === 0) return json({ id, status: 'already_queued' }, 409);
  return json({ id, status: 'pending' }, 201);
}

async function listTrendEmails(request, env) {
  if (!await trendQueueAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
  await ensureTrendInbox(env);
  const requestedLimit = Number(new URL(request.url).searchParams.get('limit') || 10);
  const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 25) : 10;
  const { results } = await env.DB.prepare(
    `SELECT id, sender, league, subject, body, received_at AS receivedAt
     FROM trend_email_inbox WHERE status = 'pending' ORDER BY received_at ASC LIMIT ?`
  ).bind(limit).all();
  return json({ trends: results });
}

async function markTrendEmailDelivered(request, env) {
  if (!await trendQueueAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
  let input;
  try { input = await request.json(); } catch { return json({ error: 'Expected JSON' }, 400); }
  const id = cleanTrendText(input.id, 160);
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return json({ error: 'id is invalid' }, 400);
  await ensureTrendInbox(env);
  const result = await env.DB.prepare(
    `UPDATE trend_email_inbox SET status = 'delivered', delivered_at = ? WHERE id = ? AND status = 'pending'`
  ).bind(new Date().toISOString(), id).run();
  return json({ id, status: result.meta.changes ? 'delivered' : 'already_delivered' });
}

// The Worker stores notification requests only. Kobe's authorized Apps Script
// sends the actual email from Gmail, so no mailbox credential is held here.
async function ensureRecapNotifications(env) {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS recap_notification_inbox (
      id TEXT PRIMARY KEY,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered')),
      delivered_at TEXT
    )`),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_recap_notification_pending ON recap_notification_inbox (status, created_at)')
  ]);
}

async function recapNotificationAuthorized(request, env) {
  // The existing Daily Picks Email Apps Script already has the protected
  // publisher queue secret. Accept it here as a migration-safe reader for
  // recap-status delivery, while Render keeps using the recap-specific secret
  // when it enqueues a notification.
  return await hasBearer(request, env.RECAP_NOTIFICATION_QUEUE_SECRET)
    || await hasBearer(request, env.QUEUE_INGEST_SECRET)
    || await hasBearer(request, env.TRENDS_QUEUE_SECRET)
    || await hasBearer(request, env.X_PUBLISHER_QUEUE_SECRET);
}

async function enqueueRecapNotification(request, env) {
  if (!await recapNotificationAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
  let input;
  try { input = await request.json(); } catch { return json({ error: 'Expected JSON' }, 400); }
  const id = cleanTrendText(input.id, 160);
  const recipient = cleanTrendText(input.recipient, 254).toLowerCase();
  const allowedRecipient = cleanTrendText(env.RECAP_NOTIFICATION_RECIPIENT, 254).toLowerCase();
  const subject = cleanTrendText(input.subject, 500);
  const body = cleanTrendText(input.body, RECAP_NOTIFICATION_MAX_BYTES);
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return json({ error: 'id is invalid' }, 400);
  if (!allowedRecipient || recipient !== allowedRecipient) return json({ error: 'Recipient is not authorized' }, 403);
  if (!subject || !body) return json({ error: 'subject and body are required' }, 400);
  await ensureRecapNotifications(env);
  const result = await env.DB.prepare(
    `INSERT INTO recap_notification_inbox (id, recipient, subject, body, created_at, status)
     VALUES (?, ?, ?, ?, ?, 'pending') ON CONFLICT(id) DO NOTHING`
  ).bind(id, recipient, subject, body, new Date().toISOString()).run();
  if (result.meta.changes === 0) return json({ id, status: 'already_queued' }, 409);
  return json({ id, status: 'pending' }, 201);
}

async function listRecapNotifications(request, env) {
  if (!await recapNotificationAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
  await ensureRecapNotifications(env);
  const after = new URL(request.url).searchParams.get('after');
  if (after && Number.isNaN(Date.parse(after))) return json({ error: 'after must be an ISO timestamp' }, 400);
  const statement = env.DB.prepare(
    `SELECT id, recipient, subject, body, created_at AS createdAt
     FROM recap_notification_inbox
     WHERE status = 'pending'${after ? ' AND created_at >= ?' : ''}
     ORDER BY created_at ASC LIMIT 25`
  );
  const { results } = after ? await statement.bind(new Date(after).toISOString()).all() : await statement.all();
  return json({ notifications: results });
}

async function markRecapNotificationDelivered(request, env) {
  if (!await recapNotificationAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
  let input;
  try { input = await request.json(); } catch { return json({ error: 'Expected JSON' }, 400); }
  const id = cleanTrendText(input.id, 160);
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return json({ error: 'id is invalid' }, 400);
  await ensureRecapNotifications(env);
  const result = await env.DB.prepare(
    `UPDATE recap_notification_inbox SET status = 'delivered', delivered_at = ? WHERE id = ? AND status = 'pending'`
  ).bind(new Date().toISOString(), id).run();
  return json({ id, status: result.meta.changes ? 'delivered' : 'already_delivered' });
}

// This internal endpoint deliberately accepts approved text posts, not source URLs or downloaded media.
async function enqueueXPost(request, env) {
  if (!(await hasBearer(request, env.FREE_PICK_X_QUEUE_SECRET) || await hasBearer(request, env.QUEUE_INGEST_SECRET))) return json({ error: "Unauthorized" }, 401);
  let input;
  try {
    input = await request.json();
  } catch {
    return json({ error: "Expected JSON" }, 400);
  }
  const body = typeof input.body === "string" ? input.body.trim() : "";
  const scheduleTime = Date.parse(typeof input.scheduledAt === "string" ? input.scheduledAt : "");
  const publishNow = input.publishNow === true;
  const id = typeof input.id === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(input.id) ? input.id : crypto.randomUUID();
  const limit = /^breakdown-x-\d{1,25}-[a-f0-9]{20}-00$/.test(id) ? 4000 : MAX_POST_LENGTH;
  if (!body || body.length > limit) return json({ error: `body must contain 1–${limit} characters` }, 400);
  if (!Number.isFinite(scheduleTime)) return json({ error: "scheduledAt must be an ISO-8601 date" }, 400);
  if (id.startsWith('result-x-') && !/^result-x-\d{1,25}-[a-f0-9]{20}$/.test(id)) return json({ error: 'Invalid result post id' }, 400);
  if (id.startsWith('breakdown-x-') && !/^breakdown-x-\d{1,25}-[a-f0-9]{20}-\d{2}$/.test(id)) return json({ error: 'Invalid breakdown reply id' }, 400);
  const replyMatch = /^result-x-(\d{1,25})-([a-f0-9]{20})$/.exec(id);
  const breakdownMatch = /^breakdown-x-(\d{1,25})-[a-f0-9]{20}-\d{2}$/.exec(id);
  if (replyMatch?.[1] === '0') return json({ error: 'A free-pick result requires the original X post ID for a reply' }, 422);
  if (breakdownMatch?.[1] === '0') return json({ error: 'A breakdown requires the original X post ID for a reply' }, 422);
  if (id.endsWith('-00') && breakdownMatch) {
    const legacy = await env.DB.prepare('SELECT id FROM approved_posts WHERE id = ? LIMIT 1')
      .bind(`${id.slice(0, -2)}01`).first();
    if (legacy) return json({ error: 'An earlier breakdown thread exists for this pick; review it before retrying', status: 'failed' }, 409);
  }
  if (replyMatch) {
    // The previous publisher used result-x-0 IDs for standalone results. Never
    // create a second post for one of those picks during the reply cutover.
    const legacy = await env.DB.prepare('SELECT status, x_post_id AS xPostId, last_error AS lastError FROM approved_posts WHERE id = ?')
      .bind(`result-x-0-${replyMatch[2]}`).first();
    if (legacy) return json({ error: 'A result for this pick already exists', status: legacy.status, xPostId: legacy.xPostId, lastError: legacy.lastError }, 409);
  }
  const result = await env.DB.prepare(
    `INSERT INTO approved_posts (id, channel, body, scheduled_at, status, created_at)
     VALUES (?, 'x', ?, ?, 'approved', ?)
     ON CONFLICT(id) DO NOTHING`,
  ).bind(id, body, new Date(scheduleTime).toISOString(), new Date().toISOString()).run();
  if (result.meta.changes === 0) {
    const existing = await env.DB.prepare('SELECT status, x_post_id AS xPostId, last_error AS lastError FROM approved_posts WHERE id = ?').bind(id).first();
    return json({ error: 'A post with this id already exists', status: existing?.status, xPostId: existing?.xPostId, lastError: existing?.lastError }, 409);
  }
  if (publishNow) {
    const claim = await env.DB.prepare(
      `UPDATE approved_posts SET status = 'publishing', last_error = NULL
       WHERE id = ? AND status = 'approved'`,
    ).bind(id).run();
    if (claim.meta.changes === 1) await publishXPost({ id, body, scheduledAt: new Date(scheduleTime).toISOString() }, env, "queue_publish_now");
    const current = await env.DB.prepare(
      `SELECT status, x_post_id AS xPostId, last_error AS lastError
       FROM approved_posts WHERE id = ?`,
    ).bind(id).first();
    return json({ id, status: current?.status, xPostId: current?.xPostId, lastError: current?.lastError }, current?.status === "published" ? 201 : 202);
  }
  return json({ id, status: "approved", scheduledAt: new Date(scheduleTime).toISOString() }, 201);
}

async function getFreePickXParent(request, env) {
  if (!(await hasBearer(request, env.FREE_PICK_X_QUEUE_SECRET) || await hasBearer(request, env.QUEUE_INGEST_SECRET))) return json({ error: 'Unauthorized' }, 401);
  const url = new URL(request.url);
  const queueId = url.searchParams.get('queueId');
  const date = url.searchParams.get('date');
  if (!/^free-x-[a-f0-9]{40}$/.test(queueId || '') || !validDate(date)) return json({ error: 'A valid queueId and date are required' }, 400);
  const queued = await env.DB.prepare('SELECT x_post_id AS xPostId FROM approved_posts WHERE id = ? AND status = ?').bind(queueId, 'published').first();
  if (/^\d+$/.test(String(queued?.xPostId || ''))) return json({ xPostId: queued.xPostId });
  const stored = await getFreePickText(env, `${FREE_PICK_BY_DATE_PREFIX}${date}.json`);
  let pick;
  try { pick = stored ? JSON.parse(stored) : null; } catch { pick = null; }
  if (pick?.xQueueId === queueId && /^\d+$/.test(String(pick.xPostId || ''))) return json({ xPostId: pick.xPostId });
  return json({ error: 'Original X post has no confirmed receipt' }, 404);
}

async function listRecentPosts(request, env) {
  if (!(await hasBearer(request, env.FREE_PICK_X_QUEUE_SECRET) || await hasBearer(request, env.QUEUE_INGEST_SECRET))) return json({ error: "Unauthorized" }, 401);
  const { results } = await env.DB.prepare(
    `SELECT id, body, scheduled_at AS scheduledAt, status, published_at AS publishedAt, x_post_id AS xPostId, last_error AS lastError
     FROM approved_posts ORDER BY created_at DESC LIMIT 25`,
  ).all();
  return json({ posts: results });
}

// Staff uses this endpoint once with the final daily image. The stored image is
// then served to the public Free Pick page and attached to the corresponding X Post.
async function publishFreePick(request, env, ctx) {
  // Keep website publication isolated from the broader queue credential. The
  // legacy queue secret remains accepted so existing operators do not break
  // during the credential split.
  const authorized = await hasBearer(request, env.FREE_PICK_SITE_PUBLISH_SECRET)
    || await hasBearer(request, env.QUEUE_INGEST_SECRET);
  if (!authorized) return json({ error: "Unauthorized" }, 401);
  if (!hasFreePickStore(env)) return json({ error: "Free Pick media storage is not configured" }, 503);
  const contentTypeHeader = request.headers.get("content-type") || "";
  let input = {};
  let image = null;
  let story = null;
  let reel = null;
  let contentType = "";
  if (contentTypeHeader.includes("multipart/form-data")) {
    let form;
    try { form = await request.formData(); } catch { return json({ error: "Could not read the upload" }, 400); }
    input = Object.fromEntries([...form.entries()].filter(([key, value]) => typeof value === "string").map(([key, value]) => [key, value]));
    image = form.get("image");
    story = form.get("story");
    reel = form.get("reel");
    contentType = image instanceof File ? image.type : "";
  } else if (contentTypeHeader.includes("application/json")) {
    try { input = await request.json(); } catch { return json({ error: "Expected valid JSON" }, 400); }
  } else {
    return json({ error: "Expected multipart form data or JSON" }, 400);
  }

  const extension = ALLOWED_IMAGE_TYPES.get(contentType);
  if (image && (!(image instanceof File) || !extension)) return json({ error: "image must be a JPG, PNG, or WebP file" }, 400);
  if (image && (image.size < 1 || image.size > FREE_PICK_MAX_BYTES)) return json({ error: "image must be no larger than 5 MB" }, 400);
  if (story && (!(story instanceof File) || story.type !== "image/jpeg")) return json({ error: "story must be a JPEG file" }, 400);
  if (story && (story.size < 1 || story.size > FREE_PICK_MAX_BYTES)) return json({ error: "story must be no larger than 5 MB" }, 400);
  if (reel && (!(reel instanceof File) || reel.type !== "video/mp4" || reel.size < 1 || reel.size > FREE_PICK_REEL_MAX_BYTES)) return json({ error: "reel must be an MP4 file no larger than 20 MB" }, 400);

  const publishedDate = validDate(String(input.date || input.publishedDate || "")) || phoenixDate();
  const details = normalizeFreePickDetails(input.details || input);
  if (!details.selection && !details.pick) return json({ error: "selection or pick is required when no image is supplied" }, 400);
  // Multipart text fields normalize LF to CRLF. Restore the approved X copy
  // before measuring its length or persisting it for the website.
  const caption = String(input.caption || `Today’s free pick is live. Join the free Discord: ${DISCORD_INVITE_URL}`).replace(/\r\n?/g, '\n').trim();
  if (!caption || caption.length > MAX_POST_LENGTH) return json({ error: `caption must contain 1–${MAX_POST_LENGTH} characters` }, 400);
  const replace = String(input.replace || "").toLowerCase() === "true";
  const existing = await readFreePick(env);
  if (existing?.publishedDate === publishedDate && existing.xStatus === "published" && !replace) {
    return json({
      error: "A free pick has already been published for this date. Send replace=true only when intentionally replacing it.",
      ...publicFreePick(existing, new URL(request.url).origin),
      xPosted: true,
    }, 409);
  }

  let objectKey = null;
  let storyObjectKey = null;
  let reelObjectKey = null;
  if (image) {
    objectKey = `free-picks/${publishedDate}/${crypto.randomUUID()}.${extension}`;
    await putFreePickObject(env, objectKey, image, contentType, "public, max-age=31536000, immutable");
  }
  if (story) {
    storyObjectKey = `free-picks/${publishedDate}/story-${crypto.randomUUID()}.jpg`;
    await putFreePickObject(env, storyObjectKey, story, "image/jpeg", "public, max-age=31536000, immutable");
  }
  if (reel) {
    reelObjectKey = `free-picks/${publishedDate}/reel-${crypto.randomUUID()}.mp4`;
    await putFreePickObject(env, reelObjectKey, reel, "video/mp4", "public, max-age=31536000, immutable");
  }

  const xEnabled = Boolean(env.X_CLIENT_ID);
  const pickId = typeof input.pickId === "string" && /^[A-Za-z0-9_-]{4,160}$/.test(input.pickId) ? input.pickId : null;
  const xQueueId = typeof input.xQueueId === "string" && /^free-x-[a-f0-9]{40}$/.test(input.xQueueId) ? input.xQueueId : null;
  const pick = { publishedDate, caption, details, pickId, xQueueId, objectKey, storyObjectKey, reelObjectKey, updatedAt: new Date().toISOString(), xStatus: image && xEnabled ? "pending" : "not_requested" };
  await writeFreePick(pick, env);
  await putFreePickObject(env, `${FREE_PICK_BY_DATE_PREFIX}${publishedDate}.json`, JSON.stringify(pick), "application/json; charset=UTF-8", "no-store");
  if (publishedDate === phoenixDate()) {
    await env.FREE_PICK_KV?.put(FREE_PICK_DAY_STATE_KEY, JSON.stringify({ date: publishedDate, status: 'published' }));
    const emailTask = queuePublishedFreePickEmails(env, pick, new URL(request.url).origin);
    if (ctx?.waitUntil) ctx.waitUntil(emailTask);
    else await emailTask;
  }
  if (!image) return json({ ...publicFreePick(pick, new URL(request.url).origin), xPosted: false, message: "Text-only Free Pick published to the website." }, 201);
  if (!xEnabled) return json({ ...publicFreePick(pick, new URL(request.url).origin), xPosted: false, message: "Image Free Pick published to the website; X is disabled in this environment." }, 201);
  try {
    const xPostId = await publishFreePickToX(image, contentType, caption, env);
    pick.xStatus = "published";
    pick.xPostId = xPostId;
    pick.xPublishedAt = new Date().toISOString();
    await writeFreePick(pick, env);
    await putFreePickObject(env, `${FREE_PICK_BY_DATE_PREFIX}${publishedDate}.json`, JSON.stringify(pick), 'application/json; charset=UTF-8', 'no-store');
    return json({ ...publicFreePick(pick, new URL(request.url).origin), xPosted: true }, 201);
  } catch (error) {
    pick.xStatus = "needs_attention";
    pick.xError = String(error.message || error).slice(0, 300);
    await writeFreePick(pick, env);
    console.error("Free Pick site update succeeded but X publish did not", { publishedDate, message: pick.xError });
    return json({ ...publicFreePick(pick, new URL(request.url).origin), xPosted: false, message: "The Free Pick page is live, but X needs attention before the post can be published." }, 202);
  }
}

async function queuePublishedFreePickEmails(env, pick, origin) {
  if (!env.DB || !await freePickGateEnabled(env)) return;
  await ensureEmailSubscribers(env);
  const publicPick = publicFreePick(pick, origin);
  const pickJson = JSON.stringify(publicPick);
  let afterEmail = '';
  for (;;) {
    const { results } = await env.DB.prepare(`SELECT s.email, s.unsubscribe_token FROM email_subscribers s
      JOIN email_subscriber_tags t ON t.email = s.email AND t.tag = 'free-pick-subscriber'
      WHERE s.subscribed = 1 AND s.email > ? ORDER BY s.email LIMIT 100`).bind(afterEmail).all();
    if (!results.length) break;
    const now = new Date().toISOString();
    const inserts = [];
    for (const row of results) {
      inserts.push(env.DB.prepare(`INSERT OR IGNORE INTO free_pick_email_outbox
        (id, email, pick_json, unsubscribe_token, created_at) VALUES (?, ?, ?, ?, ?)`)
        .bind(await sha256Hex(`${row.email}:${pick.publishedDate}`), row.email, pickJson, row.unsubscribe_token, now));
    }
    await env.DB.batch(inserts);
    afterEmail = results[results.length - 1].email;
    if (results.length < 100) break;
  }
  await deliverPendingFreePickEmails(env);
}

async function getCurrentFreePick(request, env) {
  if (!hasFreePickStore(env)) return json({ error: "Free Pick media storage is not configured" }, 503, corsHeaders(request));
  const pick = await readFreePick(env);
  if (!pick) return json({ error: "No current free pick" }, 404, corsHeaders(request));
  let xReceipt = null;
  let instagram = null;
  let instagramConnectionStatus = 'unavailable';
  let instagramStory = null;
  let instagramStoryStatus = 'unavailable';
  let instagramReel = null;
  let instagramReelStatus = 'unavailable';
  if (env.DB && pick.xQueueId) {
    xReceipt = await env.DB.prepare(`SELECT status, published_at AS xPublishedAt, x_post_id AS xPostId, last_error AS xError FROM approved_posts WHERE id = ?`).bind(pick.xQueueId).first();
  } else if (env.DB && pick.updatedAt) {
    const start = new Date(Date.parse(pick.updatedAt) - 60_000).toISOString();
    const end = new Date(Date.parse(pick.updatedAt) + 10 * 60_000).toISOString();
    xReceipt = await env.DB.prepare(`SELECT status, published_at AS xPublishedAt, x_post_id AS xPostId, last_error AS xError FROM approved_posts WHERE id LIKE 'free-x-%' AND created_at BETWEEN ? AND ? ORDER BY created_at ASC LIMIT 1`).bind(start, end).first();
  }
  if (env.DB) {
    try {
      instagram = await env.DB.prepare(`SELECT account_id AS accountId, expires_at AS expiresAt FROM instagram_connections_v2 WHERE target = 'kobebettinghub'`).first();
      instagramConnectionStatus = !instagram ? 'not_connected' : instagram.expiresAt <= Date.now() ? 'expired' : 'connected';
    } catch { /* The Instagram worker has not installed its schema or D1 is unavailable. */ }
    try {
      instagramStory = await env.DB.prepare(`SELECT state, published_at AS publishedAt, last_error AS lastError FROM instagram_story_deliveries WHERE pick_id = ?`).bind(pick.pickId).first();
      instagramStoryStatus = instagramStory?.state || (!pick.storyObjectKey ? 'not_ready' : instagramConnectionStatus === 'connected' ? 'pending' : instagramConnectionStatus);
    } catch { /* A missing receipt table must never break the Free Pick page. */ }
    try {
      instagramReel = await env.DB.prepare(`SELECT state, published_at AS publishedAt, last_error AS lastError FROM instagram_reel_deliveries WHERE pick_id = ?`).bind(pick.pickId).first();
      instagramReelStatus = instagramReel?.state || (!pick.reelObjectKey ? 'not_ready' : instagramConnectionStatus === 'connected' ? 'pending' : instagramConnectionStatus);
    } catch { /* A missing receipt table must never break the Free Pick page. */ }
  }
  const resolved = xReceipt ? { ...pick, xStatus: xReceipt.status, xPublishedAt: xReceipt.xPublishedAt || null, xPostId: xReceipt.xPostId || null, xError: xReceipt.xError || null } : pick;
  return json({ ...publicFreePick(resolved, new URL(request.url).origin), instagramStatus: instagramStoryStatus, instagramConnectionStatus,
    instagramAccountId: instagramConnectionStatus === 'connected' ? instagram.accountId : null,
    instagramStoryStatus, instagramStoryPublishedAt: instagramStory?.publishedAt ? new Date(instagramStory.publishedAt).toISOString() : null,
    instagramStoryError: instagramStory?.lastError || null,
    instagramReelStatus, instagramReelPublishedAt: instagramReel?.publishedAt ? new Date(instagramReel.publishedAt).toISOString() : null,
    instagramReelError: instagramReel?.lastError || null }, 200, corsHeaders(request));
}

function normalizedFreePickResults(input) {
  const validDateValue = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const count = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 1000000 ? value : null;
  const record = (value) => {
    if (!value || typeof value !== 'object') return null;
    const wins = count(value.wins), losses = count(value.losses), pushes = count(value.pushes), voids = count(value.voids);
    return [wins, losses, pushes, voids].every((item) => item !== null) ? { wins, losses, pushes, voids } : null;
  };
  const win = (value) => {
    if (!validDateValue(value?.date) || typeof value?.selection !== 'string' || !value.selection.trim()) return null;
    if (typeof value?.postUrl !== 'string' || !/^https:\/\/discord\.com\/channels\/\d+\/\d+\/\d+$/.test(value.postUrl)) return null;
    const units = value.netUnits === null ? null : Number(value.netUnits);
    if (units !== null && (!Number.isFinite(units) || units <= 0 || units > 10000)) return null;
    return {
      date: value.date,
      selection: value.selection.slice(0, 180),
      line: String(value.line || '').slice(0, 80),
      odds: String(value.odds || '').slice(0, 24),
      netUnits: units,
      postUrl: value.postUrl,
    };
  };
  if (!input || !validDateValue(input.operatingDate) || !Number.isFinite(Date.parse(input.generatedAt || ''))) return null;
  const overall = record(input.overall), today = record(input.today), pending = count(input.pending);
  if (!overall || !today || pending === null || !Array.isArray(input.recentWins) || !Array.isArray(input.bestWins)
    || input.recentWins.length > 5 || input.bestWins.length > 3) return null;
  const recentWins = input.recentWins.map(win), bestWins = input.bestWins.map(win);
  if ([...recentWins, ...bestWins].some((item) => !item)) return null;
  return { generatedAt: new Date(input.generatedAt).toISOString(), operatingDate: input.operatingDate, overall, today, pending, recentWins, bestWins };
}

async function putFreePickResults(request, env) {
  if (!await hasBearer(request, env.FREE_PICK_SITE_PUBLISH_SECRET)) return json({ error: 'Unauthorized' }, 401);
  if (!hasFreePickStore(env)) return json({ error: 'Free Pick storage is unavailable' }, 503);
  const raw = await request.text();
  if (raw.length > 20000) return json({ error: 'Results snapshot is too large' }, 413);
  let input;
  try { input = JSON.parse(raw); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const snapshot = normalizedFreePickResults(input);
  if (!snapshot) return json({ error: 'Invalid verified results snapshot' }, 400);
  const previous = await getFreePickText(env, FREE_PICK_RESULTS_KEY);
  if (previous) {
    let old;
    try { old = JSON.parse(previous); } catch { old = null; }
    if (old?.generatedAt && Date.parse(old.generatedAt) > Date.parse(snapshot.generatedAt)) {
      return json({ error: 'An older snapshot cannot replace newer results' }, 409);
    }
  }
  await putFreePickObject(env, FREE_PICK_RESULTS_KEY, JSON.stringify(snapshot), 'application/json; charset=UTF-8', 'no-store');
  return json({ status: 'updated', generatedAt: snapshot.generatedAt });
}

async function getFreePickResults(request, env) {
  if (!hasFreePickStore(env)) return json({ error: 'Free Pick storage is unavailable' }, 503, corsHeaders(request));
  const raw = await getFreePickText(env, FREE_PICK_RESULTS_KEY);
  if (!raw) return json({ error: 'Verified Free Pick results are not available yet' }, 404, corsHeaders(request));
  let snapshot;
  try { snapshot = normalizedFreePickResults(JSON.parse(raw)); } catch { snapshot = null; }
  if (!snapshot) return json({ error: 'Verified Free Pick results are unavailable' }, 503, corsHeaders(request));
  const headers = corsHeaders(request);
  headers.set('cache-control', 'no-store');
  return json(snapshot, 200, headers);
}

function normalizedPublicResults(input) {
  const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const count = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 1000000 ? value : null;
  const record = (value) => {
    if (!value || typeof value !== 'object') return null;
    const wins = count(value.wins), losses = count(value.losses), pushes = count(value.pushes), voids = count(value.voids);
    return [wins, losses, pushes, voids].every((item) => item !== null) ? { wins, losses, pushes, voids } : null;
  };
  const item = (value) => {
    if (!value || !validDate(value.date) || typeof value.selection !== 'string' || !value.selection.trim()) return null;
    if (!['W', 'L', 'P', 'V'].includes(value.result)) return null;
    return resultMetadata.publicMetadata({ source: String(value.source || '').slice(0, 120), sportStatus: value.sportStatus === 'needs_review' ? 'needs_review' : 'source', id: String(value.id || '').slice(0, 90), date: value.date, sport: String(value.sport || '').slice(0, 40), selection: value.selection.slice(0, 180), line: String(value.line || '').slice(0, 80), odds: String(value.odds || '').slice(0, 24), result: value.result });
  };
  if (!input || !validDate(input.operatingDate) || !Number.isFinite(Date.parse(input.generatedAt || ''))) return null;
  const overall = record(input.overall), today = record(input.today), pending = count(input.pending), settled = count(input.settled);
  if (!overall || !today || pending === null || settled === null || !Array.isArray(input.recent) || input.recent.length > 50) return null;
  if (input.trackingSince != null && (!validDate(input.trackingSince) || input.trackingSince > input.operatingDate)) return null;
  const recent = input.recent.map(item);
  if (recent.some((value) => !value)) return null;
  if (input.wins != null && (!Array.isArray(input.wins) || input.wins.length > 5000)) return null;
  const wins = input.wins == null ? null : input.wins.map(item);
  if (wins && wins.some((value) => !value || value.result !== 'W')) return null;
  let expertRecords;
  if (input.expertRecords != null) {
    const value = input.expertRecords;
    if (!validDate(value.date) || value.date > input.operatingDate || !Array.isArray(value.experts) || value.experts.length > 500) return null;
    const experts = value.experts.map(entry => {
      const result = record(entry), pending = count(entry?.pending);
      if (!result || pending === null || typeof entry.source !== 'string' || !entry.source.trim() || entry.source.length > 120) return null;
      return { source: entry.source.trim(), ...result, pending };
    });
    if (experts.some(entry => !entry)) return null;
    expertRecords = { date: value.date, experts };
  }
  let writeupRecord = null;
  if (input.writeupRecord != null) {
    const value = input.writeupRecord, totals = record(value), unresolved = count(value.pending);
    if (!totals || unresolved === null || value.scope !== 'writeup_channels'
      || unresolved > pending || Object.keys(totals).some(key => totals[key] > overall[key])
      || !validDate(value.through) || value.through > input.operatingDate
      || (value.trackingSince !== null && (!validDate(value.trackingSince) || value.trackingSince > value.through))
      || (value.trackingSince === null && Object.values(totals).reduce((a,b) => a+b, unresolved) !== 0)) return null;
    writeupRecord = { scope: 'writeup_channels', ...totals, pending: unresolved,
      trackingSince: value.trackingSince, through: value.through };
  }
  const byDay = input.byDay;
  if (byDay !== undefined) {
    if (!Array.isArray(byDay) || byDay.length > 15000 || byDay.some(row =>
      !Array.isArray(row) || row.length!==7 || !validDate(row[0]) ||
      typeof row[1]!=='string' || row[1].length>120 || typeof row[2]!=='string' || row[2].length>40 ||
      row.slice(3).some(v=>!Number.isSafeInteger(v)||v<0))) return null;
    if (['wins','losses','pushes','voids'].some((k,i)=>byDay.reduce((sum,row)=>sum+row[i+3],0)!==overall[k]))return null;
  }
  return { ...(byDay ? {byDay} : {}), generatedAt: new Date(input.generatedAt).toISOString(), operatingDate: input.operatingDate, overall, today, pending, settled, recent, ...(wins && { wins }), ...(expertRecords && { expertRecords }), writeupRecord, trackingSince: input.trackingSince || null };
}

async function putPublicResults(request, env) {
  if (!await hasBearer(request, env.FREE_PICK_SITE_PUBLISH_SECRET)) return json({ error: 'Unauthorized' }, 401);
  if (!hasFreePickStore(env)) return json({ error: 'Results storage is unavailable' }, 503);
  const raw = await request.text();
  if (raw.length > 2000000) return json({ error: 'Results snapshot is too large' }, 413);
  let input;
  try { input = JSON.parse(raw); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const snapshot = normalizedPublicResults(input);
  if (!snapshot) return json({ error: 'Invalid verified results snapshot' }, 400);
  await putFreePickObject(env, PUBLIC_RESULTS_KEY, JSON.stringify(snapshot), 'application/json; charset=UTF-8', 'no-store');
  return json({ status: 'updated', generatedAt: snapshot.generatedAt });
}

async function getPublicResults(request, env) {
  if (!hasFreePickStore(env)) return json({ error: 'Results storage is unavailable' }, 503, corsHeaders(request));
  const raw = await getFreePickText(env, PUBLIC_RESULTS_KEY);
  if (!raw) return json({ error: 'Verified results are not available yet' }, 404, corsHeaders(request));
  let snapshot;
  try { snapshot = normalizedPublicResults(JSON.parse(raw)); } catch { snapshot = null; }
  if (!snapshot) return json({ error: 'Verified results are unavailable' }, 503, corsHeaders(request));
  const headers = corsHeaders(request);
  headers.set('cache-control', 'no-store');
  return json(snapshot, 200, headers);
}

async function getCurrentFreePickImage(request, env) {
  if (!hasFreePickStore(env)) return new Response("Free Pick media storage is not configured", { status: 503, headers: corsHeaders(request) });
  const pick = await readFreePick(env);
  if (!pick) return new Response("No current free pick", { status: 404, headers: corsHeaders(request) });
  const object = await getFreePickObject(env, pick.objectKey);
  if (!object) return new Response("Current free pick image was not found", { status: 404, headers: corsHeaders(request) });
  const headers = new Headers(corsHeaders(request));
  if (object.writeHttpMetadata) object.writeHttpMetadata(headers);
  if (object.httpEtag) headers.set("etag", object.httpEtag);
  if (object.contentType) headers.set("content-type", object.contentType);
  headers.set("cache-control", "public, max-age=300");
  return new Response(object.body, { headers });
}

async function getFreePickStory(request, env) {
  if (!hasFreePickStore(env)) return new Response("Free Pick media storage is not configured", { status: 503, headers: corsHeaders(request) });
  const segment = new URL(request.url).pathname.split('/').pop();
  const publishedDate = validDate(segment) ? segment : null;
  if (!publishedDate) return new Response("A valid story date is required", { status: 400, headers: corsHeaders(request) });
  const stored = await getFreePickText(env, `${FREE_PICK_BY_DATE_PREFIX}${publishedDate}.json`);
  let pick;
  try { pick = stored ? JSON.parse(stored) : null; } catch { pick = null; }
  if (!pick?.storyObjectKey) return new Response("Free Pick Story was not found", { status: 404, headers: corsHeaders(request) });
  const object = await getFreePickObject(env, pick.storyObjectKey);
  if (!object) return new Response("Free Pick Story was not found", { status: 404, headers: corsHeaders(request) });
  const headers = new Headers(corsHeaders(request));
  if (object.writeHttpMetadata) object.writeHttpMetadata(headers);
  if (object.httpEtag) headers.set("etag", object.httpEtag);
  headers.set("content-type", "image/jpeg");
  headers.set("cache-control", "public, max-age=31536000, immutable");
  headers.set("content-disposition", `inline; filename="kobes-betting-hub-${publishedDate}-story.jpg"`);
  return new Response(object.body, { headers });
}

async function getFreePickReel(request, env) {
  if (!hasFreePickStore(env)) return new Response('Free Pick media storage is not configured', { status: 503 });
  const segment = new URL(request.url).pathname.split('/').pop();
  const publishedDate = validDate(segment) ? segment : null;
  if (!publishedDate) return new Response('A valid reel date is required', { status: 400 });
  const stored = await getFreePickText(env, `${FREE_PICK_BY_DATE_PREFIX}${publishedDate}.json`);
  let pick;
  try { pick = stored ? JSON.parse(stored) : null; } catch { pick = null; }
  if (!pick?.reelObjectKey) return new Response('Free Pick Reel was not found', { status: 404 });
  const object = await getFreePickObject(env, pick.reelObjectKey);
  if (!object) return new Response('Free Pick Reel was not found', { status: 404 });
  const body = object.body instanceof ArrayBuffer ? object.body : await new Response(object.body).arrayBuffer();
  const headers = new Headers(corsHeaders(request));
  headers.set('content-type', 'video/mp4');
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  headers.set('accept-ranges', 'bytes');
  headers.set('content-disposition', `inline; filename="kobes-betting-hub-${publishedDate}-reel.mp4"`);
  const range = request.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/);
  if (range) {
    const start = range[1] ? Number(range[1]) : Math.max(0, body.byteLength - Number(range[2]));
    const end = range[1] && range[2] ? Number(range[2]) : body.byteLength - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || end >= body.byteLength) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${body.byteLength}` } });
    headers.set('content-range', `bytes ${start}-${end}/${body.byteLength}`);
    return new Response(body.slice(start, end + 1), { status: 206, headers });
  }
  return new Response(body, { headers });
}

const CALENDAR_SLOTS = new Set([
  'mon0900', 'mon1500', 'mon1830', 'tue1500', 'tue1900',
  'wed0900', 'wed1430', 'wed1800', 'thu1530', 'thu1930',
  'fri0900', 'fri1500', 'fri1900', 'sat1500', 'sat1830',
  'sun1130', 'sun2030',
]);
async function ensureCalendarTable(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS calendar_posts (
    id TEXT PRIMARY KEY, pacific_date TEXT NOT NULL, slot TEXT NOT NULL,
    scheduled_at TEXT NOT NULL, x_text TEXT NOT NULL, media_key TEXT NOT NULL,
    approved_by TEXT NOT NULL, evidence TEXT NOT NULL, created_at TEXT NOT NULL,
    x_state TEXT NOT NULL DEFAULT 'approved', x_post_id TEXT, x_attempted_at TEXT, x_error TEXT,
    ig_state TEXT NOT NULL DEFAULT 'approved', ig_container_id TEXT, ig_media_id TEXT,
    ig_attempted_at TEXT, ig_error TEXT,
    UNIQUE(pacific_date, slot)
  )`).run();
}

function calendarDateTime(id, scheduledAt) {
  const match = /^cal-(\d{4})(\d{2})(\d{2})-([a-z]{3}\d{4})$/.exec(id);
  if (!match || !CALENDAR_SLOTS.has(match[4])) return null;
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  const instant = Date.parse(scheduledAt);
  const midday = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(instant) || !Number.isFinite(midday.getTime()) || midday.toISOString().slice(0, 10) !== date) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short'
  }).formatToParts(new Date(instant)).filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
  if (`${parts.year}-${parts.month}-${parts.day}` !== date
    || `${parts.hour}${parts.minute}` !== match[4].slice(3)
    || parts.weekday.toLowerCase() !== match[4].slice(0, 3)) return null;
  return { date, slot: match[4], instant };
}

async function enqueueCalendarPost(request, env) {
  if (!(await hasBearer(request, env.FREE_PICK_SITE_PUBLISH_SECRET) || await hasBearer(request, env.QUEUE_INGEST_SECRET))) return json({ error: 'Unauthorized' }, 401);
  if (!hasFreePickStore(env)) return json({ error: 'Calendar media storage is not configured' }, 503);
  if (Number(request.headers.get('content-length') || 0) > FREE_PICK_MAX_BYTES + 64 * 1024) return json({ error: 'Upload exceeds 5 MB' }, 413);
  let form;
  try { form = await request.formData(); }
  catch { return json({ error: 'Could not read calendar upload' }, 400); }
  const id = String(form.get('id') || '');
  const scheduledAt = String(form.get('scheduledAt') || '');
  const xText = String(form.get('xText') || '').trim();
  const approvedBy = String(form.get('approvedBy') || '');
  const evidence = String(form.get('evidence') || '').trim();
  const image = form.get('image');
  const timing = calendarDateTime(id, scheduledAt);
  if (!timing || timing.instant < Date.now() + 10 * 60_000 || timing.instant > Date.now() + 14 * 86_400_000) return json({ error: 'Invalid or stale Pacific calendar slot' }, 422);
  if (!xText.includes(DISCORD_INVITE_URL) || xText.length > 280 || !/^\d{15,25}$/.test(approvedBy) || !evidence || evidence.length > 1000) return json({ error: 'Approved copy or evidence is invalid' }, 422);
  if (!(image instanceof File) || image.type !== 'image/jpeg' || image.size < 100 || image.size > FREE_PICK_MAX_BYTES) return json({ error: 'A JPEG Story image is required' }, 422);
  const bytes = await image.arrayBuffer();
  const magic = new Uint8Array(bytes);
  if (magic[0] !== 0xff || magic[1] !== 0xd8 || magic[magic.length - 2] !== 0xff || magic[magic.length - 1] !== 0xd9) return json({ error: 'Image is not a complete JPEG' }, 422);
  await ensureCalendarTable(env);
  const existing = await env.DB.prepare('SELECT x_state AS xState, x_post_id AS xPostId, ig_state AS igState, ig_media_id AS igMediaId FROM calendar_posts WHERE id = ?').bind(id).first();
  if (existing) return json({ id, status: 'already_queued', ...existing }, 409);
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
  const mediaKey = `calendar/${id}-${digest}.jpg`;
  await putFreePickObject(env, mediaKey, bytes, 'image/jpeg', 'public, max-age=31536000, immutable');
  const result = await env.DB.prepare(`INSERT INTO calendar_posts (id, pacific_date, slot, scheduled_at, x_text, media_key, approved_by, evidence, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`)
    .bind(id, timing.date, timing.slot, new Date(timing.instant).toISOString(), xText, mediaKey, approvedBy, evidence, new Date().toISOString()).run();
  if (result.meta.changes !== 1) return json({ id, status: 'already_queued' }, 409);
  return json({ id, status: 'approved', scheduledAt: new Date(timing.instant).toISOString(), xState: 'approved', igState: 'approved', imageUrl: `${new URL(request.url).origin}/media/calendar/${id}/${digest}.jpg` }, 201);
}

async function listCalendarPosts(request, env) {
  if (!(await hasBearer(request, env.FREE_PICK_SITE_PUBLISH_SECRET) || await hasBearer(request, env.QUEUE_INGEST_SECRET))) return json({ error: 'Unauthorized' }, 401);
  await ensureCalendarTable(env);
  const rows = await env.DB.prepare(`SELECT id, pacific_date AS date, slot, scheduled_at AS scheduledAt, x_text AS xText, x_state AS xState,
    x_post_id AS xPostId, x_error AS xError, ig_state AS igState, ig_media_id AS igMediaId,
    ig_error AS igError FROM calendar_posts ORDER BY scheduled_at DESC LIMIT 30`).all();
  return json({ posts: rows.results });
}

async function editCalendarCaption(request, env) {
  if (!await hasBearer(request, env.FREE_PICK_SITE_PUBLISH_SECRET)) return json({ error: 'Unauthorized' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Expected JSON' }, 400); }
  const id = String(body?.id || '');
  const expectedText = String(body?.expectedText || '');
  const xText = String(body?.xText || '').trim();
  const approvedBy = String(body?.approvedBy || '');
  if (!/^cal-\d{8}-[a-z]{3}\d{4}$/.test(id) || !expectedText || !xText
    || xText.length > 280 || !xText.includes(DISCORD_INVITE_URL)
    || !/^\d{15,25}$/.test(approvedBy)) return json({ error: 'Invalid approved caption' }, 422);
  await ensureCalendarTable(env);
  // Both destinations must be untouched. This CAS also loses safely to either
  // publisher's claim and to another editor's change.
  const changed = await env.DB.prepare(`UPDATE calendar_posts SET x_text=?, approved_by=?
    WHERE id=? AND x_text=? AND x_state='approved' AND ig_state='approved'
      AND scheduled_at > ? AND x_post_id IS NULL AND ig_media_id IS NULL`)
    .bind(xText, approvedBy, id, expectedText, new Date(Date.now() + 10 * 60_000).toISOString()).run();
  if (changed.meta.changes !== 1) return json({ error: 'Caption changed, dispatch started, or slot is within 10 minutes; refresh status' }, 409);
  return json({ id, status: 'edited', xText, approvedBy }, 200);
}

async function getCalendarImage(request, env) {
  const segments = new URL(request.url).pathname.split('/');
  const id = segments[3], digest = segments[4]?.replace(/\.jpg$/, '');
  if (!/^cal-\d{8}-[a-z]{3}\d{4}$/.test(id || '') || !/^[a-f0-9]{64}$/.test(digest || '')) return new Response(null, { status: 404 });
  await ensureCalendarTable(env);
  const row = await env.DB.prepare('SELECT media_key AS mediaKey FROM calendar_posts WHERE id = ?').bind(id).first();
  if (row?.mediaKey !== `calendar/${id}-${digest}.jpg`) return new Response(null, { status: 404 });
  const asset = await getFreePickObject(env, row.mediaKey);
  if (!asset) return new Response(null, { status: 404 });
  return new Response(asset.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
}

async function ensureResultStoryTable(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS instagram_result_stories (
    pick_id TEXT PRIMARY KEY, result_digest TEXT NOT NULL, image_key TEXT NOT NULL,
    approved_by TEXT NOT NULL, verified_at TEXT NOT NULL, source TEXT NOT NULL,
    approved_copy TEXT NOT NULL, created_at TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'approved', container_id TEXT, media_id TEXT,
    attempted_at TEXT, published_at TEXT, last_error TEXT
  )`).run();
}

async function enqueueResultStory(request, env) {
  if (!await hasBearer(request, env.FREE_PICK_SITE_PUBLISH_SECRET)) return json({ error: 'Unauthorized' }, 401);
  if (!env.DB || !hasFreePickStore(env)) return json({ error: 'Result Story storage is not configured' }, 503);
  if (Number(request.headers.get('content-length') || 0) > FREE_PICK_MAX_BYTES + 64 * 1024) return json({ error: 'Upload exceeds 5 MB' }, 413);
  let form;
  try { form = await request.formData(); } catch { return json({ error: 'Expected result Story form' }, 400); }
  const pickId = String(form.get('pickId') || '');
  const resultDigest = String(form.get('resultDigest') || '');
  const approvedBy = String(form.get('approvedBy') || '');
  const verifiedAt = String(form.get('verifiedAt') || '');
  const source = String(form.get('source') || '');
  const copy = String(form.get('copy') || '').trim();
  const image = form.get('image');
  if (!/^[A-Za-z0-9_-]{4,160}$/.test(pickId) || !/^[a-f0-9]{20}$/.test(resultDigest)
    || !/^\d{15,25}$/.test(approvedBy) || !source.trim() || source.length > 1000
    || !Number.isFinite(Date.parse(verifiedAt)) || Date.parse(verifiedAt) > Date.now() + 60_000
    || Date.parse(verifiedAt) < Date.now() - 7 * 86400_000
    || !/FREE PICK RESULT: (WIN|LOSS|PUSH|VOID)/.test(copy) || !copy.includes('Final: ') || copy.length > 280)
    return json({ error: 'Verified, newly approved result facts are required' }, 422);
  if (!(image instanceof File) || image.type !== 'image/jpeg' || image.size < 100 || image.size > FREE_PICK_MAX_BYTES)
    return json({ error: 'A result Story JPEG is required' }, 422);
  const bytes = await image.arrayBuffer();
  const magic = new Uint8Array(bytes);
  if (magic[0] !== 0xff || magic[1] !== 0xd8 || magic[magic.length - 2] !== 0xff || magic[magic.length - 1] !== 0xd9)
    return json({ error: 'Image is not a complete JPEG' }, 422);
  await ensureResultStoryTable(env);
  const prior = await env.DB.prepare('SELECT result_digest AS digest, state, media_id AS mediaId FROM instagram_result_stories WHERE pick_id=?').bind(pickId).first();
  if (prior) return json({ pickId, status: prior.digest === resultDigest ? 'already_queued' : 'conflicting_result', state: prior.state, mediaId: prior.mediaId }, prior.digest === resultDigest ? 200 : 409);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(n => n.toString(16).padStart(2, '0')).join('');
  const imageKey = `free-picks/result-story/${pickId}-${hash}.jpg`;
  await putFreePickObject(env, imageKey, bytes, 'image/jpeg', 'public, max-age=31536000, immutable');
  const inserted = await env.DB.prepare(`INSERT INTO instagram_result_stories
    (pick_id,result_digest,image_key,approved_by,verified_at,source,approved_copy,created_at)
    VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`).bind(pickId, resultDigest, imageKey, approvedBy,
      new Date(Date.parse(verifiedAt)).toISOString(), source, copy, new Date().toISOString()).run();
  if (inserted.meta.changes !== 1) return json({ pickId, status: 'already_queued' }, 200);
  return json({ pickId, status: 'approved', imageUrl: `${new URL(request.url).origin}/media/free-pick/result-story/${pickId}/${hash}.jpg` }, 201);
}

async function resultStoryStatus(request, env) {
  if (!await hasBearer(request, env.FREE_PICK_SITE_PUBLISH_SECRET)) return json({ error: 'Unauthorized' }, 401);
  await ensureResultStoryTable(env);
  const pickId = new URL(request.url).searchParams.get('pickId');
  if (!/^[A-Za-z0-9_-]{4,160}$/.test(pickId || '')) return json({ error: 'pickId is required' }, 400);
  const row = await env.DB.prepare('SELECT pick_id AS pickId,state,media_id AS mediaId,published_at AS publishedAt,last_error AS lastError FROM instagram_result_stories WHERE pick_id=?').bind(pickId).first();
  return row ? json(row) : json({ error: 'Not found' }, 404);
}

async function getResultStoryImage(request, env) {
  const parts = new URL(request.url).pathname.split('/');
  const pickId = parts[4], hash = parts[5]?.replace(/\.jpg$/, '');
  await ensureResultStoryTable(env);
  const row = await env.DB.prepare('SELECT image_key AS imageKey FROM instagram_result_stories WHERE pick_id=?').bind(pickId).first();
  if (row?.imageKey !== `free-picks/result-story/${pickId}-${hash}.jpg`) return new Response(null, { status: 404 });
  const asset = await getFreePickObject(env, row.imageKey);
  if (!asset) return new Response(null, { status: 404 });
  return new Response(asset.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
}

function pacificCalendarDate(instant) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
}

async function calendarCapacityUsed(env, date, currentId) {
  const reels = await env.DB.prepare("SELECT COUNT(DISTINCT pick_id) AS count FROM instagram_reel_deliveries WHERE operating_date=? AND state='published'").bind(date).first().catch(() => ({ count: 0 }));
  const freeX = await env.DB.prepare("SELECT scheduled_at AS scheduledAt FROM approved_posts WHERE id LIKE 'free-x-%' AND status='published' AND scheduled_at >= ? AND scheduled_at < ?")
    .bind(`${date}T00:00:00Z`, new Date(Date.parse(`${date}T00:00:00Z`) + 2 * 86400000).toISOString()).all();
  const freeXCount = freeX.results.filter(post => pacificCalendarDate(post.scheduledAt) === date).length;
  const calendar = await env.DB.prepare("SELECT COUNT(*) AS count FROM calendar_posts WHERE pacific_date=? AND id<>? AND (x_state='published' OR ig_state='published')").bind(date, currentId).first();
  return Math.max(Number(reels?.count || 0), freeXCount) + Number(calendar?.count || 0);
}

async function dispatchCalendarX(scheduledTime, env, publishImage = publishFreePickToX) {
  await ensureCalendarTable(env);
  const now = new Date(scheduledTime || Date.now()).toISOString();
  const rows = await env.DB.prepare(`SELECT id, pacific_date AS date, media_key AS mediaKey FROM calendar_posts
    WHERE x_state = 'approved' AND scheduled_at <= ? AND scheduled_at >= ? ORDER BY scheduled_at LIMIT 10`)
    .bind(now, new Date(Date.parse(now) - 20 * 60_000).toISOString()).all();
  for (const row of rows.results) {
    if (await calendarCapacityUsed(env, row.date, row.id) >= 4) {
      await env.DB.prepare("UPDATE calendar_posts SET x_state='held', x_error='FOUR_DAILY_CONTENT_SLOTS_USED' WHERE id=? AND x_state='approved'").bind(row.id).run();
      continue;
    }
    const claim = await env.DB.prepare("UPDATE calendar_posts SET x_state='publishing', x_attempted_at=? WHERE id=? AND x_state='approved'").bind(now, row.id).run();
    if (claim.meta.changes !== 1) continue;
    try {
      // Read after the claim so a concurrent caption edit cannot publish the
      // stale text selected before the edit transaction committed.
      const copy = await env.DB.prepare('SELECT x_text AS xText FROM calendar_posts WHERE id=? AND x_state=\'publishing\'').bind(row.id).first();
      if (!copy?.xText) throw new Error('APPROVED_CAPTION_MISSING');
      const asset = await getFreePickObject(env, row.mediaKey);
      if (!asset) throw new Error('APPROVED_IMAGE_MISSING');
      const postId = await publishImage(new Blob([asset.body], { type: 'image/jpeg' }), 'image/jpeg', copy.xText, env, 'approved_calendar_post');
      await env.DB.prepare("UPDATE calendar_posts SET x_state='published', x_post_id=?, x_error=NULL WHERE id=? AND x_state='publishing'").bind(postId, row.id).run();
    } catch (error) {
      // Provider calls can succeed while their response is lost. Never retry
      // automatically or create a second post under a new ID.
      await env.DB.prepare("UPDATE calendar_posts SET x_state='held', x_error=? WHERE id=? AND x_state='publishing'").bind(String(error?.message || error).slice(0, 200), row.id).run();
    }
  }
}

async function readFreePick(env) {
  const stored = await getFreePickText(env, FREE_PICK_STATE_KEY);
  if (!stored) return null;
  try {
    const pick = JSON.parse(stored);
    const validObjectKey = pick?.objectKey === null || typeof pick?.objectKey === "string";
    const validStoryKey = pick?.storyObjectKey == null || typeof pick?.storyObjectKey === "string";
    const validReelKey = pick?.reelObjectKey == null || typeof pick?.reelObjectKey === "string";
    return validDate(pick?.publishedDate) && validObjectKey && validStoryKey && validReelKey && typeof pick?.caption === "string" ? pick : null;
  } catch {
    return null;
  }
}

async function writeFreePick(pick, env) {
  await putFreePickObject(env, FREE_PICK_STATE_KEY, JSON.stringify(pick), "application/json; charset=UTF-8", "no-store");
}

function socialEmailHelpers() { return { hasBearer, readFreePick, putFreePickObject, getFreePickObject, phoenixDate, json, base64FromArrayBuffer }; }

function hasFreePickStore(env) {
  return Boolean(env.FREE_PICK_MEDIA || env.FREE_PICK_KV);
}

async function putFreePickObject(env, key, value, contentType, cacheControl) {
  if (env.FREE_PICK_MEDIA) {
    await env.FREE_PICK_MEDIA.put(key, value, { httpMetadata: { contentType, cacheControl } });
    return;
  }
  await env.FREE_PICK_KV.put(key, value instanceof File ? await value.arrayBuffer() : value, {
    metadata: { contentType, cacheControl },
  });
}

async function getFreePickText(env, key) {
  if (env.FREE_PICK_MEDIA) {
    const object = await env.FREE_PICK_MEDIA.get(key);
    return object ? object.text() : null;
  }
  return env.FREE_PICK_KV.get(key, "text");
}

async function getFreePickObject(env, key) {
  if (env.FREE_PICK_MEDIA) return env.FREE_PICK_MEDIA.get(key);
  const object = await env.FREE_PICK_KV.getWithMetadata(key, "arrayBuffer");
  if (!object?.value) return null;
  return {
    body: object.value,
    contentType: object.metadata?.contentType || "application/octet-stream",
  };
}

function publicFreePick(pick, origin) {
  return {
    pickId: pick.pickId || null,
    publishedDate: pick.publishedDate,
    caption: pick.caption,
    details: pick.details || {},
    imageUrl: pick.objectKey ? `${origin}/media/free-pick/current?v=${encodeURIComponent(pick.updatedAt || pick.publishedDate)}` : null,
    storyUrl: pick.storyObjectKey ? `${origin}/media/free-pick/story/${encodeURIComponent(pick.publishedDate)}` : null,
    reelUrl: pick.reelObjectKey ? `${origin}/media/free-pick/reel/${encodeURIComponent(pick.publishedDate)}` : null,
    websiteStatus: "published",
    websitePublishedAt: pick.updatedAt || null,
    xStatus: pick.xStatus || "not_requested",
    xPublishedAt: pick.xPublishedAt || null,
    xPostId: pick.xPostId || null,
    instagramStatus: pick.storyObjectKey ? "story_ready" : "not_ready",
    instagramStoryPreparedAt: pick.storyObjectKey ? (pick.updatedAt || null) : null,
    instagramReelPreparedAt: pick.reelObjectKey ? (pick.updatedAt || null) : null,
  };
}

function normalizeFreePickDetails(input) {
  const source = input && typeof input === "object" ? input : {};
  const read = (key, fallback = "") => dailyPickText(source[key] ?? fallback, 500);
  let breakdown = [];
  try {
    const supplied = Array.isArray(source.breakdown) ? source.breakdown : JSON.parse(source.breakdownJson || '[]');
    if (Array.isArray(supplied) && supplied.length <= 8 && supplied.every(claim => typeof claim === 'string' && claim.trim() && claim.length <= 500))
      breakdown = supplied.map(claim => claim.trim());
  } catch { /* Older manual Free Picks may not have a structured breakdown. */ }
  return {
    sport: read("sport"),
    event: read("event"),
    pick: read("pick"),
    selection: read("selection"),
    line: read("line"),
    odds: read("odds"),
    units: read("units"),
    reason: read("reason"),
    breakdown,
  };
}

async function postRoadToTruckX(text, parentId, imageBase64, env) {
  const token = await getUsableXToken(env, 'road_to_truck');
  const identityResponse = await auditedXFetch(env, 'https://api.x.com/2/users/me?user.fields=username', {
    method: 'GET', headers: { authorization: `Bearer ${token.access_token}` },
  }, { triggerType: 'road_to_truck_identity', requestShape: { readOnly: true } });
  const identity = await identityResponse.json().catch(() => ({}));
  if (!identityResponse.ok || identity?.data?.username?.toLowerCase() !== 'kobesbettinghub')
    throw new Error('Connected X account is not @kobesbettinghub');
  let mediaId = null;
  const requestX = async (endpoint, payload, shape) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await auditedXFetch(env, endpoint, {
        method: 'POST', headers: { authorization: `Bearer ${token.access_token}`, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      }, { triggerType: 'road_to_truck', requestShape: shape });
      const result = await response.json().catch(() => ({}));
      if (response.status === 429 && attempt < 2) {
        await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** attempt));
        continue;
      }
      if (!response.ok || !result?.data?.id) throw new Error(xErrorDetail(result, response.status));
      return String(result.data.id);
    }
    throw new Error('X rate limit retries exhausted');
  };
  if (imageBase64) mediaId = await requestX(MEDIA_UPLOAD_ENDPOINT,
    { media: imageBase64, media_category: 'tweet_image' }, { mediaCategory: 'tweet_image', mediaPresent: true });
  return requestX(CREATE_POST_ENDPOINT,
    { text, ...(parentId ? { reply: { in_reply_to_tweet_id: parentId } } : {}),
      ...(mediaId ? { media: { media_ids: [mediaId] } } : {}) },
    { mediaCount: mediaId ? 1 : 0, textPresent: true, replyPresent: Boolean(parentId) });
}

async function publishFreePickToX(image, contentType, caption, env, triggerType = "free_pick_publish") {
  const token = await getUsableXToken(env, triggerType);
  const encodedImage = base64FromArrayBuffer(await image.arrayBuffer());
  const mediaResponse = await auditedXFetch(env, MEDIA_UPLOAD_ENDPOINT, {
    method: "POST",
    headers: { authorization: `Bearer ${token.access_token}`, "content-type": "application/json" },
    body: JSON.stringify({ media: encodedImage, media_category: "tweet_image" }),
  }, {
    triggerType,
    requestShape: { mediaCategory: "tweet_image", mediaPresent: true },
  });
  const mediaPayload = await mediaResponse.json().catch(() => ({}));
  const mediaId = mediaPayload?.data?.id;
  if (!mediaResponse.ok || !mediaId) throw new Error(xErrorDetail(mediaPayload, mediaResponse.status));

  const postResponse = await auditedXFetch(env, CREATE_POST_ENDPOINT, {
    method: "POST",
    headers: { authorization: `Bearer ${token.access_token}`, "content-type": "application/json" },
    body: JSON.stringify({ text: caption, media: { media_ids: [String(mediaId)] } }),
  }, {
    triggerType,
    requestShape: { mediaCount: 1, textPresent: true },
  });
  const postPayload = await postResponse.json().catch(() => ({}));
  if (!postResponse.ok || !postPayload?.data?.id) throw new Error(xErrorDetail(postPayload, postResponse.status));
  return String(postPayload.data.id);
}

async function dispatchDuePosts(scheduledTime, env) {
  const now = new Date(scheduledTime || Date.now()).toISOString();
  await recoverStuckPosts(now, env);
  const { results: posts } = await env.DB.prepare(
    `SELECT id, body FROM approved_posts
     WHERE channel = 'x' AND status = 'approved' AND scheduled_at <= ?
     ORDER BY scheduled_at ASC LIMIT 10`,
  ).bind(now).all();
  for (const post of posts) {
    const claim = await env.DB.prepare(
      `UPDATE approved_posts SET status = 'publishing', last_error = NULL
       WHERE id = ? AND status = 'approved'`,
    ).bind(post.id).run();
    if (claim.meta.changes === 1) await publishXPost(post, env, "scheduled_dispatch");
  }
}

async function recoverStuckPosts(now, env) {
  const cutoff = new Date(Date.parse(now) - 15 * 60 * 1000).toISOString();
  await env.DB.prepare(
    `UPDATE approved_posts SET status = 'approved', last_error = 'Recovered after interrupted publish attempt'
     WHERE status = 'publishing' AND id NOT LIKE 'result-x-%' AND id NOT LIKE 'breakdown-x-%' AND scheduled_at < ?`,
  ).bind(cutoff).run();
  await env.DB.prepare(
    `UPDATE approved_posts SET status = 'failed', last_error = 'Interrupted reply; check X before retrying'
     WHERE status = 'publishing' AND (id LIKE 'result-x-%' OR id LIKE 'breakdown-x-%') AND scheduled_at < ?`,
  ).bind(cutoff).run();
}

async function publishXPost(post, env, triggerType) {
  try {
    const replyMatch = /^(?:result-x-\d{1,25}-[a-f0-9]{20}|breakdown-x-\d{1,25}-[a-f0-9]{20}-\d{2})$/.test(post.id);
    const xBody = xPostPayload(post);
    if (xBody.quote_tweet_id && !(Math.abs(Date.now()-Date.parse(post.scheduled_at ?? post.scheduledAt)) < 120000))
      throw new Error('Expired live checkpoint');
    const token = await getUsableXToken(env, triggerType);
    const response = await auditedXFetch(env, CREATE_POST_ENDPOINT, {
      method: "POST",
      headers: { authorization: `Bearer ${token.access_token}`, "content-type": "application/json" },
      body: JSON.stringify(xBody),
    }, {
      triggerType,
      requestShape: { mediaCount: 0, textPresent: true },
    });
    const payload = await response.json().catch(() => ({}));
    if (response.ok && payload?.data?.id) {
      const publishedAt = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(`UPDATE approved_posts SET status = 'published', published_at = ?, x_post_id = ?, last_error = NULL WHERE id = ?`)
          .bind(publishedAt, payload.data.id, post.id),
        env.DB.prepare(`INSERT INTO delivery_logs (post_id, attempted_at, outcome, http_status, detail) VALUES (?, ?, 'success', ?, ?)`)
          .bind(post.id, publishedAt, response.status, `X post ${payload.data.id}`),
      ]);
      return;
    }
    await recordDeliveryFailure(post.id, response.status, xErrorDetail(payload, response.status), !replyMatch && (response.status === 429 || response.status >= 500), env);
  } catch (error) {
    await recordDeliveryFailure(post.id, null, "Network or token error while publishing", !/^(?:result|breakdown)-x-/.test(post.id), env);
    console.error("X publish failed", { postId: post.id, message: String(error) });
  }
}

function xPostPayload(post) {
  // Remove only the retired engagement gate from automated free-pick posts.
  // This also covers approved packets from a bot that has not restarted yet.
  const text = post.id.startsWith('free-x-')
    ? post.body.split('\n').filter(line => !/^❤️?\s*10 likes and we[’']ll post another free pick\.$/u.test(line.trim())).join('\n').replace(/\n{3,}/g, '\n\n').trim()
    : post.body;
  const resultMatch = /^result-x-(\d{1,25})-[a-f0-9]{20}$/.exec(post.id);
  const breakdownMatch = /^breakdown-x-(\d{1,25})-[a-f0-9]{20}-\d{2}$/.exec(post.id);
  if (resultMatch?.[1] === '0') throw new Error('Standalone free-pick result posts are disabled');
  // The progress sender reserves 90..92 for live checkpoints only. Keep
  // the same queue IDs across the switch to quotes to prevent a repeat.
  if (breakdownMatch && /-9[012]$/.test(post.id)) return {text,quote_tweet_id:breakdownMatch[1]};
  return resultMatch || breakdownMatch
    ? { text, reply: { in_reply_to_tweet_id: (resultMatch || breakdownMatch)[1] } }
    : { text };
}

async function recordDeliveryFailure(postId, httpStatus, detail, retryable, env) {
  const attemptedAt = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(`UPDATE approved_posts SET status = ?, last_error = ? WHERE id = ?`)
      .bind(retryable ? "approved" : "failed", detail.slice(0, 500), postId),
    env.DB.prepare(`INSERT INTO delivery_logs (post_id, attempted_at, outcome, http_status, detail) VALUES (?, ?, ?, ?, ?)`)
      .bind(postId, attemptedAt, retryable ? "retry" : "failed", httpStatus, detail.slice(0, 500)),
  ]);
}

function xErrorDetail(payload, status) {
  const message = payload?.detail || payload?.title || payload?.errors?.[0]?.message || "X did not accept the post";
  return `X ${status}: ${String(message)}`;
}

async function getUsableXToken(env, triggerType) {
  const token = await readXToken(env);
  if (!token?.access_token) throw new Error("No X connection exists");
  const expiresAt = Date.parse(token._storedAt || 0) + Number(token.expires_in || 0) * 1000;
  if (!token.refresh_token || !Number.isFinite(expiresAt) || Date.now() < expiresAt - 60_000) return token;
  const response = await auditedXFetch(env, TOKEN_ENDPOINT, {
    method: "POST",
    headers: { authorization: `Basic ${btoa(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`)}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: token.refresh_token }),
  }, {
    triggerType: `${triggerType}_token_refresh`,
    requestShape: { grantType: "refresh_token", refreshTokenPresent: true },
  });
  if (!response.ok) throw new Error(`X refresh failed: ${response.status}`);
  const refreshed = await response.json();
  await saveXToken(refreshed, env);
  return refreshed;
}

async function beginXAuthorization(url, env) {
  const verifier = randomBase64Url(64);
  const payload = base64UrlEncodeText(JSON.stringify({ verifier, exp: Date.now() + 600000 }));
  const state = `${payload}.${await hmac(payload, env)}`;
  const authorize = new URL(AUTHORIZE_ENDPOINT);
  authorize.search = new URLSearchParams({
    response_type: "code", client_id: env.X_CLIENT_ID, redirect_uri: `${url.origin}${CALLBACK_PATH}`,
    scope: X_SCOPES.join(" "), state, code_challenge: await sha256Base64Url(verifier), code_challenge_method: "S256",
  }).toString();
  return Response.redirect(authorize.toString(), 302);
}

async function completeXAuthorization(url, env) {
  if (url.searchParams.get("error")) return html("X authorization was declined or cancelled. You can close this page and try again.", 400);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) return html("The authorization response was incomplete.", 400);
  const data = await verifyState(state, env);
  if (!data) return html("The authorization request expired or could not be verified. Start again.", 400);
  const tokenResponse = await auditedXFetch(env, TOKEN_ENDPOINT, {
    method: "POST",
    headers: { authorization: `Basic ${btoa(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`)}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, grant_type: "authorization_code", redirect_uri: `${url.origin}${CALLBACK_PATH}`, code_verifier: data.verifier }),
  }, {
    triggerType: "oauth_callback",
    requestShape: { authorizationCodePresent: true, grantType: "authorization_code", verifierPresent: true },
  });
  if (!tokenResponse.ok) {
    console.error("X token exchange failed", { status: tokenResponse.status });
    return html("X could not complete the connection. No credential was saved; please start again.", 502);
  }
  await saveXToken(await tokenResponse.json(), env);
  return html("Kobe's Betting Hub is connected to X. You can close this page.");
}

async function saveXToken(token, env) {
  await env.DB.prepare(
    `INSERT INTO oauth_tokens (provider, encrypted_payload, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(provider) DO UPDATE SET encrypted_payload = excluded.encrypted_payload, updated_at = excluded.updated_at`,
  ).bind("x", await encrypt(JSON.stringify(token), env), new Date().toISOString()).run();
}

async function readXToken(env) {
  const row = await env.DB.prepare("SELECT encrypted_payload, updated_at FROM oauth_tokens WHERE provider = ?").bind("x").first();
  if (!row) return null;
  const token = JSON.parse(await decrypt(row.encrypted_payload, env));
  token._storedAt = row.updated_at;
  return token;
}

async function hasXConnection(env) {
  // An intentionally isolated environment has no X client binding and must not
  // touch the OAuth database merely to answer its readiness probe.
  if (!env.X_CLIENT_ID) return false;
  const row = await env.DB.prepare("SELECT 1 AS connected FROM oauth_tokens WHERE provider = ?").bind("x").first();
  return Boolean(row?.connected);
}

async function hasBearer(request, expected) {
  const actual = request.headers.get("authorization");
  return Boolean(expected && actual) && constantTimeEqual(actual, `Bearer ${expected}`);
}

async function collegeReadAllowed(request, env) {
  // The bot already holds the website publishing secret. It can read cached
  // public-source stats; only the Trends queue secret can trigger a refresh.
  return await hasBearer(request, env.TRENDS_QUEUE_SECRET) ||
    await hasBearer(request, env.FREE_PICK_SITE_PUBLISH_SECRET);
}

async function verifyState(state, env) {
  const [payload, signature] = state.split(".");
  if (!payload || !signature || !constantTimeEqual(signature, await hmac(payload, env))) return null;
  try {
    const data = JSON.parse(base64UrlDecodeText(payload));
    return data.exp > Date.now() && typeof data.verifier === "string" ? data : null;
  } catch {
    return null;
  }
}

async function hmac(value, env) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.OAUTH_STATE_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64UrlEncodeBytes(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))));
}

async function sha256Base64Url(value) {
  return base64UrlEncodeBytes(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

async function encrypt(plainText, env) {
  const key = await crypto.subtle.importKey("raw", base64ToBytes(env.TOKEN_ENCRYPTION_KEY), { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plainText));
  return `${base64UrlEncodeBytes(iv)}.${base64UrlEncodeBytes(new Uint8Array(encrypted))}`;
}

async function decrypt(payload, env) {
  const [iv, cipherText] = payload.split(".");
  if (!iv || !cipherText) throw new Error("Stored X token is malformed");
  const key = await crypto.subtle.importKey("raw", base64ToBytes(env.TOKEN_ENCRYPTION_KEY), { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64UrlToBytes(iv) }, key, base64UrlToBytes(cipherText));
  return new TextDecoder().decode(plain);
}

function randomBase64Url(bytes) {
  return base64UrlEncodeBytes(crypto.getRandomValues(new Uint8Array(bytes)));
}
function base64UrlEncodeText(value) {
  return base64UrlEncodeBytes(new TextEncoder().encode(value));
}
function base64UrlDecodeText(value) {
  return new TextDecoder().decode(base64UrlToBytes(value));
}
function base64UrlEncodeBytes(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
function base64UrlToBytes(value) {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}
function base64ToBytes(value) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}
function base64FromArrayBuffer(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunks = [];
  for (let index = 0; index < bytes.length; index += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(index, index + 0x8000)));
  }
  return btoa(chunks.join(""));
}
function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) ? value : null;
}
function phoenixDate() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Phoenix", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function constantTimeEqual(left, right) {
  const leftBytes = new TextEncoder().encode(left);
  const rightBytes = new TextEncoder().encode(right);
  if (leftBytes.length !== rightBytes.length) return false;
  let difference = 0;
  for (let index = 0; index < leftBytes.length; index += 1) difference |= leftBytes[index] ^ rightBytes[index];
  return difference === 0;
}
function corsHeaders(request) {
  const origin = request.headers.get("origin");
  const headers = new Headers({ vary: "Origin" });
  if (origin === "https://kobesbettinghub.com" || origin === "https://www.kobesbettinghub.com") {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-methods", "GET, OPTIONS");
  }
  return headers;
}
function json(value, status = 200, extraHeaders = undefined) {
  const headers = new Headers(extraHeaders);
  headers.set("content-type", "application/json; charset=UTF-8");
  return new Response(JSON.stringify(value), { status, headers });
}
function html(message, status = 200) {
  return new Response(`<!doctype html><title>Betting Hub</title><p>${message}</p>`, { status, headers: { "content-type": "text/html; charset=UTF-8" } });
}

export const __test = {
  normalizedPublicResults,
  freePickEmailLines,
  vipTrialEmailLines,
  deliverPendingFreePickEmails,
  ensureEmailSubscribers,
  auditedXFetch,
  redactedResponseShape,
  xPostPayload,
  calendarDateTime,
  dispatchCalendarX,
};
