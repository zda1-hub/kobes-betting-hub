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

// These checks run locally against existing records; none can send or publish.
const EXECUTIVE_WORKFLOWS = Object.freeze([
  'publisher_review', 'production_review', 'distribution_review', 'community_review',
  'technology_review', 'sports_review', 'integrity_review', 'experience_review', 'leads_review', 'acquisition_review', 'competitor_review', 'business_review', 'cmo_review'
]);

async function runExecutiveReview(db, parentId, token, now, fetcher) {
  const started = now.toISOString();
  for (const workflow of EXECUTIVE_WORKFLOWS) {
    const current = await db.prepare(`SELECT status FROM war_room_delegations WHERE parent_id=? AND workflow=?`)
      .bind(parentId, workflow).first();
    if (current && ['completed', 'blocked'].includes(current.status)) continue;
    // Only the current parent lease may start or replace a child attempt.
    const claim = await db.prepare(`INSERT INTO war_room_delegations
      (parent_id,workflow,department,status,started_at,lease_token)
      SELECT ?,?,?,'running',?,? WHERE EXISTS
        (SELECT 1 FROM war_room_requests WHERE id=? AND status='running' AND lease_token=?)
      ON CONFLICT(parent_id,workflow) DO UPDATE SET started_at=excluded.started_at,lease_token=excluded.lease_token
      WHERE war_room_delegations.status='running'`)
      .bind(parentId,workflow,WORKFLOWS[workflow].department,started,token,parentId,token).run();
    if (!claim.meta?.changes) return null;
    const result = await evaluateWarRoomWorkflow(db,workflow,now,fetcher,parentId);
    const finish = await db.prepare(`UPDATE war_room_delegations SET status=?,summary=?,finished_at=?
      WHERE parent_id=? AND workflow=? AND status='running' AND lease_token=? AND EXISTS
        (SELECT 1 FROM war_room_requests WHERE id=? AND status='running' AND lease_token=?)`)
      .bind(result.status,result.summary,new Date().toISOString(),parentId,workflow,token,parentId,token).run();
    if (!finish.meta?.changes) return null;
  }
  const children = await db.prepare(`SELECT status FROM war_room_delegations WHERE parent_id=?`).bind(parentId).all();
  const blocked = children.results.filter(row => row.status === 'blocked').length;
  const complete = children.results.filter(row => row.status === 'completed').length;
  if (complete + blocked !== EXECUTIVE_WORKFLOWS.length) return null;
  return {status: blocked ? 'blocked' : 'completed',
    summary: `Executive review: ${complete} checks completed; ${blocked} need owner attention. See department receipts for results.`};
}

export async function runWarRoomRequests(env, scheduledTime, onlyId = null) {
  if (!env.DB) return;
  const now = new Date(scheduledTime), at = now.toISOString();
  const stale = new Date(now.getTime() - 15 * 60000).toISOString();
  const { results } = await env.DB.prepare(`SELECT id,workflow FROM war_room_requests
    WHERE (status='queued' OR (status='running' AND started_at < ?)) AND (? IS NULL OR id=?)
    ORDER BY created_at LIMIT 5`).bind(stale,onlyId,onlyId).all();
  for (const row of results) {
    const token = crypto.randomUUID();
    const claim = await env.DB.prepare(`UPDATE war_room_requests SET status='running',started_at=?,lease_token=?
      WHERE id=? AND (status='queued' OR (status='running' AND started_at < ?))`).bind(at,token,row.id,stale).run();
    if (!claim.meta?.changes) continue;
    const result = row.workflow === 'executive_review'
      ? await runExecutiveReview(env.DB,row.id,token,now,env.WAR_ROOM_FETCH || fetch)
      : await evaluateWarRoomWorkflow(env.DB,row.workflow,now,env.WAR_ROOM_FETCH || fetch);
    if (!result) continue;
    await env.DB.prepare(`UPDATE war_room_requests SET status=?,summary=?,finished_at=?
      WHERE id=? AND status='running' AND lease_token=?`)
      .bind(result.status,result.summary,new Date().toISOString(),row.id,token).run();
  }
}
