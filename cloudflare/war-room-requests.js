import { WORKFLOWS, evaluateWarRoomWorkflow } from './war-room-jobs.js';

// The caller authenticates before reaching this function. Only fixed, read-only
// workflows and UUID idempotency keys are accepted; no user-provided text is stored.
export async function enqueueWarRoomRequest(db, input, now = new Date()) {
  const id = String(input?.requestId || '').toLowerCase();
  const workflow = String(input?.workflow || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)
      || !Object.hasOwn(WORKFLOWS, workflow)) return { status: 'invalid' };
  const prior = await db.prepare('SELECT workflow,status FROM war_room_requests WHERE id=?').bind(id).first();
  if (prior) return prior.workflow === workflow ? { status: 'duplicate', jobStatus: prior.status } : { status: 'conflict' };
  const insert = await db.prepare(`INSERT OR IGNORE INTO war_room_requests(id,workflow,department,status,created_at)
    SELECT ?,?,?,'queued',? WHERE (SELECT COUNT(*) FROM war_room_requests WHERE status IN ('queued','running')) < 25`)
    .bind(id, workflow, WORKFLOWS[workflow].department, now.toISOString()).run();
  if (insert.meta?.changes) return { status: 'queued' };
  const existing = await db.prepare('SELECT workflow,status FROM war_room_requests WHERE id=?').bind(id).first();
  return existing ? (existing.workflow === workflow ? { status: 'duplicate', jobStatus: existing.status } : { status: 'conflict' }) : { status: 'full' };
}

export async function runWarRoomRequests(env, scheduledTime) {
  if (!env.DB) return;
  const now = new Date(scheduledTime), at = now.toISOString();
  const stale = new Date(now.getTime() - 15 * 60000).toISOString();
  const { results } = await env.DB.prepare(`SELECT id,workflow FROM war_room_requests
    WHERE status='queued' OR (status='running' AND started_at < ?) ORDER BY created_at LIMIT 5`).bind(stale).all();
  for (const row of results) {
    const token = crypto.randomUUID();
    const claim = await env.DB.prepare(`UPDATE war_room_requests SET status='running',started_at=?,lease_token=?
      WHERE id=? AND (status='queued' OR (status='running' AND started_at < ?))`).bind(at,token,row.id,stale).run();
    if (!claim.meta?.changes) continue;
    const result = await evaluateWarRoomWorkflow(env.DB,row.workflow,now);
    await env.DB.prepare(`UPDATE war_room_requests SET status=?,summary=?,finished_at=?
      WHERE id=? AND status='running' AND lease_token=?`)
      .bind(result.status,result.summary,new Date().toISOString(),row.id,token).run();
  }
}
