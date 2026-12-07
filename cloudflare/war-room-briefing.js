// Internal, read-only briefing. No content, member, billing or publishing actions.
const SOURCES = [
  ['calendar', "SELECT COUNT(*) AS count FROM calendar_posts WHERE scheduled_at >= ? AND (x_state IN ('approved','scheduled','pending') OR ig_state IN ('approved','scheduled','pending'))"],
  ['xFailed', "SELECT COUNT(*) AS count FROM approved_posts WHERE status IN ('failed','held') AND created_at >= ?"],
  ['cmo', "SELECT COUNT(*) AS count FROM war_room_agent_reports WHERE agent = 'cmo' AND occurred_at >= ?"],
];

export async function runWarRoomBriefing(env, scheduledTime) {
  if (!env.DB) return { status: 'unavailable' };
  const now = new Date(scheduledTime);
  if (!Number.isFinite(now.getTime())) throw new Error('Invalid scheduled time');
  // Phoenix does not observe daylight saving time.
  const local = new Date(now.getTime() - 7 * 3600000);
  if (local.getUTCHours() < 7) return { status: 'not_due' };
  const day = local.toISOString().slice(0, 10);
  const started = now.toISOString();
  const stale = new Date(now.getTime() - 15 * 60000).toISOString();
  const attempt = crypto.randomUUID();
  // One run per day; a crashed run may be reclaimed after its lease expires.
  const claim = await env.DB.prepare(`INSERT INTO war_room_briefings (day, status, attempt, started_at)
    VALUES (?, 'running', ?, ?) ON CONFLICT(day) DO UPDATE SET
    attempt=excluded.attempt, started_at=excluded.started_at
    WHERE status='running' AND started_at < ?`).bind(day, attempt, started, stale).run();
  if (!claim.meta?.changes) return { status: 'already_recorded' };
  const values = {};
  const unavailable = [];
  const since = new Date(now.getTime() - 24 * 3600000).toISOString();
  for (const [name, sql] of SOURCES) {
    try { values[name] = Number((await env.DB.prepare(sql).bind(name === 'calendar' ? started : since).first()).count); }
    catch { unavailable.push(name); }
  }
  const parts = [];
  if (values.calendar !== undefined) parts.push(`${values.calendar} upcoming approved calendar item(s)`);
  if (values.xFailed !== undefined) parts.push(`${values.xFailed} failed or held X item(s) created in the last 24 hours`);
  if (values.cmo !== undefined) parts.push(`${values.cmo} CMO report(s) in the last 24 hours`);
  if (unavailable.length) parts.push(`Sources unavailable: ${unavailable.join(', ')}`);
  const status = unavailable.length ? 'blocked' : 'completed';
  const summary = parts.join('. ') + '.';
  const finished = new Date().toISOString();
  const result = await env.DB.prepare(`UPDATE war_room_briefings SET status=?, summary=?, finished_at=?
    WHERE day=? AND attempt=? AND status='running'`).bind(status, summary, finished, day, attempt).run();
  return { status: result.meta?.changes ? status : 'lost_lease', day };
}
