'use strict';

// A read-only source scan. It never downloads a clip, queues a review card,
// schedules a post, or calls Instagram's publishing API.
const fs = require('node:fs/promises');
const path = require('node:path');
const { scanAccounts } = require('./instagram-reel-discovery');

const ACCOUNTS = path.join(__dirname, '..', 'data', 'instagram', 'source-accounts.txt');
function phoenixDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
function phoenixHour(now = new Date()) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Phoenix', hour: '2-digit', hourCycle: 'h23' }).format(now));
}
function enabled(env) {
  return env.INSTAGRAM_MEME_DISCOVERY_ENABLED === 'true' && Boolean(env.INSTAGRAM_DISCOVERY_TOKEN && env.INSTAGRAM_DISCOVERY_ACCOUNT_ID && env.DATABASE_URL);
}
async function runNightly({ env = process.env, now = new Date(), query, readFile = fs.readFile, scan = scanAccounts } = {}) {
  if (!enabled(env)) return { status: 'disabled_or_missing_credential' };
  if (typeof query !== 'function') throw new Error('Durable database is required for Instagram discovery');
  const day = phoenixDate(now);
  const claimed = await query(`INSERT INTO instagram_meme_discovery_runs (phoenix_date,status)
    VALUES ($1,'running') ON CONFLICT (phoenix_date) DO NOTHING RETURNING phoenix_date`, [day]);
  if (!claimed?.rows?.length) return { status: 'already_attempted', day };
  try {
    const text = await readFile(ACCOUNTS, 'utf8');
    const report = await scan({ text, accessToken: env.INSTAGRAM_DISCOVERY_TOKEN,
      accountId: env.INSTAGRAM_DISCOVERY_ACCOUNT_ID, now });
    const attempted = report.accounts.filter(a => a.status !== 'not_scanned').length;
    const status = attempted === report.accounts.length && report.accounts.every(a => a.status === 'complete') ? 'complete' : 'partial';
    // The scanner removes media URLs and credentials before making a report.
    await query(`UPDATE instagram_meme_discovery_runs SET status=$2,completed_at=now(),
      attempted_accounts=$3,eligible_candidates=$4,report=$5::jsonb WHERE phoenix_date=$1`,
    [day, status, attempted, report.candidates.length, JSON.stringify(report)]);
    return { status, day, attempted, total: report.accounts.length, candidates: report.candidates.length };
  } catch (error) {
    await query(`UPDATE instagram_meme_discovery_runs SET status='failed',completed_at=now(),error_code=$2 WHERE phoenix_date=$1`,
      [day, error.code ? String(error.code).slice(0,64) : 'scan_failed']);
    throw new Error('Instagram discovery failed; no credentials or provider responses logged');
  }
}
function startNightly({ env = process.env, query, reviewBatch, reviewTopup, log = console } = {}) {
  if (!enabled(env)) { log.info?.('Instagram meme discovery is disabled or missing its credential.'); return null; }
  const tick = async () => {
    const now = new Date();
    const day=phoenixDate(now);
    const normalDue=phoenixHour(now) === 23 || env.INSTAGRAM_MEME_STARTUP_DATE === day;
    const topupDue=env.INSTAGRAM_MEME_TOPUP_DATE === day;
    if (!normalDue && !topupDue) return;
    try {
      if (normalDue) log.info?.('Instagram meme discovery:', await runNightly({ env, now, query }));
      if (env.INSTAGRAM_MEME_AUTO_REVIEW_ENABLED === 'true') {
        const rows=await query("SELECT report FROM instagram_meme_discovery_runs WHERE phoenix_date=$1 AND status IN ('complete','partial')",[day]);
        const report=rows?.rows?.[0]?.report;
        if (report && normalDue && typeof reviewBatch === 'function') log.info?.('Instagram meme private review:', await reviewBatch(report,day));
        if (report && topupDue && typeof reviewTopup === 'function') log.info?.('Instagram meme top-up:', await reviewTopup(report,day));
      }
    } catch (error) { log.error?.(error.message); }
  };
  void tick();
  return setInterval(() => void tick(), 5 * 60 * 1000);
}
module.exports = { phoenixDate, phoenixHour, enabled, runNightly, startNightly };
