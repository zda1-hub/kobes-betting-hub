# KBH search referrals and paid VIP attribution

The existing dashboard groups sources separately from landing pages. The new private, read-only report in `scripts/organic-vip-report.cjs` follows each consented search session through checkout, a first observed positive USD subscription invoice from a successfully processed live Stripe webhook, a recorded VIP activation and currently active paid VIP status. It never calls checkout, Stripe or Discord, writes to the database, changes consent, or returns individual identifiers. No public UI changed.

Run `node scripts/organic-vip-report.cjs 28` in the KBH Render shell. The optional day count selects complete Phoenix calendar days by visit date. Outcomes are observed through the time of the report. A trial may activate VIP before its first payment. Payment counts are historical subscriptions, not unique people, net revenue or current Discord role checks. The active column also requires a recorded active association, active subscription, unexpired term and no entitlement block. The report excludes configured DASHBOARD_TEST_CUSTOMER_IDS if present. That optional list was absent in the checked bot environment.

Use Google Search Console by page and query alongside this report to prioritize pages. Unpaid search is estimated from known search host referrers without recognized campaign or ad signals. Referrer signals do not prove organic placement. Private search terms, returning customers in other sessions and users declining analytics cannot be individually attributed. Do not assign a subscription to a keyword.

## Verification

On December 21 MST the working copy ran read-only on the Render Postgres primary. The public schema had one analytics_sessions table. There were recent Discord join events and December 21 billing events. The latest recorded site session was December 12 at 13:51 UTC. No sessions were recorded for December 14–20. There were 11 for November 23–December 20 and none had eligible search referrals. The September 22–December 20 cohort contained 770 sessions and 19 qualifying visits (17 Google, two Bing), including five sessions with Join views and no linked checkout starts. **Paid conversions remain unknown** because session evidence is stale. Missing sessions alone cannot distinguish low traffic, declined consent or ingestion problems.

Six tests passed with `node --test scripts/organic-vip-report.test.mjs scripts/search-attribution.test.mjs`. At the time of this check the script had been streamed for the production read only, with no deployment or migration.
