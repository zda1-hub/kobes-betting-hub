// Bounded operations checks only. This worker cannot post, message, or alter access.
const WORKFLOWS = Object.freeze({
  publisher_review: { department: 'Social Media', sources: [
    ['queued X', "SELECT COUNT(*) AS count FROM approved_posts WHERE status IN ('approved','pending','queued')"],
    ['held or failed X', "SELECT COUNT(*) AS count FROM approved_posts WHERE status IN ('held','failed')"],
    ['upcoming calendar', "SELECT COUNT(*) AS count FROM calendar_posts WHERE scheduled_at >= ? AND (x_state = 'approved' OR ig_state = 'approved')", true],
  ] },
  cmo_review: { department: 'Executive AI Management', sources: [
    ['CMO reports in the last 24 hours', "SELECT COUNT(*) AS count FROM war_room_agent_reports WHERE agent='cmo' AND occurred_at >= ? AND occurred_at <= ?", 'window'],
  ] },
});

export async function runWarRoomJobs(env, scheduledTime) {
  if (!env.DB) return { status: 'unavailable' };
  const now = new Date(scheduledTime);
  if (!Number.isFinite(now.getTime())) throw new Error('Invalid scheduled time');
  const local = new Date(now.getTime() - 7 * 3600000);
  if (local.getUTCHours() < 7) return { status: 'not_due' };
  const day = local.toISOString().slice(0, 10), at = now.toISOString();
  const stale = new Date(now.getTime() - 15 * 60000).toISOString();
  for (const [workflow, spec] of Object.entries(WORKFLOWS)) {
    const id = `${workflow}:${day}`;
    await env.DB.prepare(`INSERT OR IGNORE INTO war_room_jobs
      (id,workflow,department,operating_day,status,created_at) VALUES (?,?,?,?,'queued',?)`)
      .bind(id, workflow, spec.department, day, at).run();
    const token = crypto.randomUUID();
    const claimed = await env.DB.prepare(`UPDATE war_room_jobs SET status='running',started_at=?,lease_token=?
      WHERE id=? AND (status='queued' OR (status='running' AND started_at < ?))`)
      .bind(at, token, id, stale).run();
    if (!claimed.meta?.changes) continue;
    const results = [], missing = [];
    for (const [name, sql, mode] of spec.sources) {
      try {
        let query = env.DB.prepare(sql);
        if (mode === true) query = query.bind(at);
        if (mode === 'window') query = query.bind(new Date(now.getTime() - 86400000).toISOString(), at);
        const row = await query.first();
        if (!Number.isSafeInteger(Number(row?.count)) || Number(row.count) < 0) throw new Error('invalid count');
        results.push(`${name}: ${Number(row.count)}`);
      } catch { missing.push(name); }
    }
    if (missing.length) results.push(`Unavailable: ${missing.join(', ')}`);
    const status = missing.length ? 'blocked' : 'completed';
    await env.DB.prepare(`UPDATE war_room_jobs SET status=?,summary=?,finished_at=?
      WHERE id=? AND status='running' AND lease_token=?`)
      .bind(status, results.join('; '), new Date().toISOString(), id, token).run();
  }
  return { status: 'processed', day };
}
