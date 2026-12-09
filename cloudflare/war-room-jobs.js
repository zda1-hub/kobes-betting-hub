import { reviewCompetitors } from './war-room-competitors.js';
import { reviewIndustry } from './war-room-industry.js';

// Bounded operations checks only. This worker cannot post, message, or alter access.
export const WORKFLOWS = Object.freeze({
  executive_review: { department: 'Executive AI Management', sources: [] },
  competitor_review: { department: 'Competitor Intelligence', sources: [] },
  business_review: { department: 'Business Development', sources: [] },
  publisher_review: { department: 'Social Media', sources: [
    ['queued X', "SELECT COUNT(*) AS count FROM approved_posts WHERE status IN ('approved','pending','queued')"],
    ['held or failed X', "SELECT COUNT(*) AS count FROM approved_posts WHERE status IN ('held','failed')", null, true],
    ['upcoming calendar', "SELECT COUNT(*) AS count FROM calendar_posts WHERE scheduled_at >= ? AND (x_state = 'approved' OR ig_state = 'approved')", true],
  ] },
  production_review: { department: 'Production', note: 'Counts include historical records; held items are not approval to publish.', sources: [
    ['held X calendar items', "SELECT COUNT(*) AS count FROM calendar_posts WHERE x_state='held'", null, true],
    ['held Instagram calendar items', "SELECT COUNT(*) AS count FROM calendar_posts WHERE ig_state='held'", null, true],
  ] },
  distribution_review: { department: 'Daily Distribution', note: 'Counts include historical records; older Reels and Stories are not automatically eligible for backfill. Held items require review before any retry.', sources: [
    ['unpublished Reel deliveries', "SELECT COUNT(*) AS count FROM instagram_reel_deliveries WHERE state <> 'published'"],
    ['unpublished Reel deliveries with errors', "SELECT COUNT(*) AS count FROM instagram_reel_deliveries WHERE state <> 'published' AND last_error IS NOT NULL", null, true],
    ['unpublished Free Pick Story deliveries', "SELECT COUNT(*) AS count FROM instagram_story_deliveries WHERE state <> 'published'"],
    ['unpublished Free Pick Story deliveries with errors', "SELECT COUNT(*) AS count FROM instagram_story_deliveries WHERE state <> 'published' AND last_error IS NOT NULL", null, true],
  ] },
  community_review: { department: 'Discord Community', note: 'Uncompleted claims need review; they do not establish whether a Discord message was sent. Do not automatically retry.', sources: [
    ['Discord truck posts recorded', "SELECT COUNT(*) AS count FROM posted_log WHERE platform='discord' AND status='posted'"],
    ['Discord truck posts skipped', "SELECT COUNT(*) AS count FROM posted_log WHERE platform='discord' AND status='skipped'"],
    ['Discord truck posts recorded in the last 24 hours', "SELECT COUNT(*) AS count FROM posted_log WHERE platform='discord' AND status='posted' AND posted_at >= ? AND posted_at <= ?", 'window'],
    ['Discord truck claims without a completion receipt for over 24 hours', "SELECT COUNT(*) AS count FROM posted_log WHERE platform='discord' AND status='claimed' AND claimed_at < ?", 'beforeWindow', true],
  ] },
  technology_review: { department: 'Technology', sources: [
    ['X API calls in the last 24 hours', "SELECT COUNT(*) AS count FROM x_api_call_audit WHERE occurred_at >= ? AND occurred_at <= ?", 'window'],
    ['X API HTTP or network errors in the last 24 hours', "SELECT COUNT(*) AS count FROM x_api_call_audit WHERE outcome IN ('HTTP_ERROR','NETWORK_ERROR') AND occurred_at >= ? AND occurred_at <= ?", 'window', true],
  ] },
  sports_review: { department: 'Sports Intelligence', note: 'An attempt without a completed receipt may still be running; investigate before treating it as a provider failure.', sources: [
    ['college data refresh attempts in the last 24 hours', "SELECT COUNT(*) AS count FROM trends_college_refresh_attempt WHERE attempted_at >= ? AND attempted_at <= ?", 'window'],
    ['completed college data refreshes in the last 24 hours', "SELECT COUNT(*) AS count FROM trends_college_refresh WHERE checked_at >= ? AND checked_at <= ?", 'window'],
    ['college refresh attempts without a completed receipt', "SELECT COUNT(*) AS count FROM trends_college_refresh_attempt AS a WHERE a.sport IN ('cfb','cbb') AND a.attempted_at >= ? AND a.attempted_at <= ? AND NOT EXISTS (SELECT 1 FROM trends_college_refresh AS r WHERE r.sport=a.sport AND r.game_date=a.game_date)", 'window', true],
    ['active college provider cooldowns', "SELECT COUNT(*) AS count FROM trends_college_cooldown WHERE observed_at <= ? AND until_at > ?", 'atTwice', true],
  ] },
  integrity_review: { department: 'Compliance & Risk', sources: [
    ['referral abuse flags in the last 24 hours', "SELECT COUNT(*) AS count FROM wall_abuse_flags WHERE created_at >= ? AND created_at <= ?", 'window', true],
  ] },
  acquisition_review: { department: 'Advertising', note: 'Recorded source labels are not proof of paid advertising; ad spend and paid conversions are not connected.', sources: [
    ['Free Pick form-view events labeled X in the last 24 hours', "SELECT COUNT(*) AS count FROM free_pick_gate_events WHERE event='form_view' AND source IN ('x','kobe_x') AND occurred_at >= ? AND occurred_at <= ?", 'window'],
    ['Free Pick form-view events labeled Google in the last 24 hours', "SELECT COUNT(*) AS count FROM free_pick_gate_events WHERE event='form_view' AND source='google' AND occurred_at >= ? AND occurred_at <= ?", 'window'],
  ] },
  leads_review: { department: 'Sales & Membership', sources: [
    ['recorded Free Pick form view events (not unique people)', "SELECT COUNT(*) AS count FROM free_pick_gate_events WHERE event='form_view' AND occurred_at >= ? AND occurred_at <= ?", 'window'],
    ['recorded successful Free Pick form submissions (not paid memberships)', "SELECT COUNT(*) AS count FROM free_pick_gate_events WHERE event='submit_success' AND occurred_at >= ? AND occurred_at <= ?", 'window'],
  ] },
  experience_review: { department: 'Customer Experience', note: 'Provider acceptance does not confirm inbox delivery; a pending item with a prior attempt may be awaiting a retry.', sources: [
    ['Free Pick emails awaiting delivery', "SELECT COUNT(*) AS count FROM free_pick_email_outbox WHERE status IN ('pending','sending')"],
    ['Pending Free Pick emails with a previous delivery attempt', "SELECT COUNT(*) AS count FROM free_pick_email_outbox WHERE status = 'pending' AND attempts > 0"],
    ['Free Pick emails accepted in the last 24 hours', "SELECT COUNT(*) AS count FROM free_pick_email_receipts WHERE accepted_at >= ? AND accepted_at <= ?", 'window'],
    ['Free Pick emails awaiting delivery for over 24 hours', "SELECT COUNT(*) AS count FROM free_pick_email_outbox WHERE status IN ('pending','sending') AND created_at < ?", 'beforeWindow', true],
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
  for (const workflow of ['publisher_review', 'cmo_review']) {
    const spec = WORKFLOWS[workflow];
    const id = `${workflow}:${day}`;
    await env.DB.prepare(`INSERT OR IGNORE INTO war_room_jobs
      (id,workflow,department,operating_day,status,created_at) VALUES (?,?,?,?,'queued',?)`)
      .bind(id, workflow, spec.department, day, at).run();
    const token = crypto.randomUUID();
    const claimed = await env.DB.prepare(`UPDATE war_room_jobs SET status='running',started_at=?,lease_token=?
      WHERE id=? AND (status='queued' OR (status='running' AND started_at < ?))`)
      .bind(at, token, id, stale).run();
    if (!claimed.meta?.changes) continue;
    const { status, summary } = await evaluateWarRoomWorkflow(env.DB, workflow, now);
    await env.DB.prepare(`UPDATE war_room_jobs SET status=?,summary=?,finished_at=?
      WHERE id=? AND status='running' AND lease_token=?`)
      .bind(status, summary, new Date().toISOString(), id, token).run();
  }
  return { status: 'processed', day };
}

export async function evaluateWarRoomWorkflow(db, workflow, now, fetcher = fetch, parentId = null) {
  if (workflow === 'competitor_review') return reviewCompetitors(fetcher);
  if (workflow === 'business_review') return reviewIndustry(db, now, parentId);
  const spec = WORKFLOWS[workflow];
  if (!spec) throw new Error('Unsupported workflow');
  const at = now.toISOString(), results = [], missing = [], alerts = [];
  for (const [name, sql, mode, alertWhenPositive] of spec.sources) {
    try {
      let query = db.prepare(sql);
      if (mode === true) query = query.bind(at);
      if (mode === 'window') query = query.bind(new Date(now.getTime() - 86400000).toISOString(), at);
      if (mode === 'beforeWindow') query = query.bind(new Date(now.getTime() - 86400000).toISOString());
      if (mode === 'atTwice') query = query.bind(at, at);
      const row = await query.first();
      if (row?.count === null || row?.count === undefined || row.count === '' || !Number.isSafeInteger(Number(row.count)) || Number(row.count) < 0) throw new Error('invalid count');
      results.push(`${name}: ${Number(row.count)}`);
      if (alertWhenPositive && Number(row.count) > 0) alerts.push(name);
    } catch { missing.push(name); }
  }
  if (missing.length) results.push(`Owner attention: source unavailable (${missing.join(', ')})`);
  if (alerts.length) results.push(`Owner attention: ${alerts.join(', ')}`);
  if (spec.note) results.push(spec.note);
  return { status: missing.length || alerts.length ? 'blocked' : 'completed', summary: results.join('; ') };
}
