# KBH COO and CMO status feed

The private war room can display KBH-only work from Grok Bot's CMO and a separate KBH COO. It does not read either bot's chat. Existing publisher receipts remain the source of truth for actual publishing.

`POST /api/ops/war-room/agent-report` on the publisher Worker accepts a short status receipt with `Authorization: Bearer <KBH_AGENT_REPORT_SECRET>`. Give this reporting-only secret to the KBH CMO and KBH COO through Grok Bot's secret storage, never through chat or a repository file. Do not give them `DASHBOARD_STATS_SECRET` or a publishing key. The reporter must send one receipt after a meaningful state change, not at every poll.

```json
{
  "eventId": "cmo-reel-20261206-scheduled",
  "project": "kbh",
  "agent": "cmo",
  "status": "scheduled",
  "area": "video",
  "summary": "Reel scheduled for 4:30 PM Arizona time.",
  "occurredAt": "2026-12-06T21:45:00Z"
}
```

Allowed agents: `cmo`, `coo`. Allowed states: `working`, `scheduled`, `completed`, `blocked`. Allowed areas: `social`, `content`, `video`, `review`, `analytics`, `operations`. A receipt is rejected if its project is not `kbh`, its timestamp is stale, or its summary contains a URL, email, money amount, or obvious cross-venture/secret terms. Event IDs are idempotent. The endpoint returns `accepted: false` for a duplicate. It provides status only and cannot approve or publish content.

The publisher stores recent receipts in `war_room_agent_reports` (migration `005_war_room_agent_reports.sql`). The existing admin session reads them through the checkout Worker's private service binding. The UI shows the latest report per agent; without one it says `Unconnected`. The visual robot moves only when a recent `working` receipt exists. This is not proof that a Grok Bot routine is still running beyond the receipt time.

Deployment sequence: apply migration 005 to the publisher D1 database, set `KBH_AGENT_REPORT_SECRET` as a publisher Worker secret, deploy publisher and site, then configure both KBH Grok Bots with the same reporting-only endpoint and secret. Submit a genuine CMO test receipt and verify it appears in the signed-in war room. Keep the ventures-wide COO disconnected from this feed.
