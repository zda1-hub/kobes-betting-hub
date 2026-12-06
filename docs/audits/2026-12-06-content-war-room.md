# Content War Room — December 6, 2026

Requested: build a shared visual KBH operations room based on the supplied video, with room for later worker stations.

Affected files: `admin-war-room.html`, `admin-war-room.css`, `admin-war-room.js`, `admin-analytics.html`, `scripts/prepare-public-site.mjs`, `cloudflare/bettinghub-publisher.js`, `cloudflare/kobes-checkout-worker.js`, and focused tests.

Before: the private analytics page had publishing metrics but no visual operations floor or station view. After: `/admin/war-room` uses the existing Discord admin session, reads bounded publisher receipts through an authenticated service endpoint, and shows station status, recent events and the approved calendar. Draft/editorial work without telemetry is explicitly marked unconnected. No action buttons publish content.

Verification: production site build passed; focused publisher and site-build tests passed (42/42). The full suite ran 1,313 tests: 1,294 passed, 8 failed and 11 were skipped. The failures concern ESPN evidence, Discord archive recovery, an older first-month offer, backdrop, and guide caching; none are in the changed files. Source inspection and static build do not prove final browser layout. A local WebKit screenshot attempt was blocked by the machine's mismatched Swift toolchain/SDK; browser visual review is pending while Instagram browser authentication takeover is active.

State: local branch only, not published. The site route and both Workers must be deployed before live data is available.
