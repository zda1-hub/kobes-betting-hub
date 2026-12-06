# Content War Room — December 6, 2026

Requested: build a shared visual KBH operations room based on the supplied video, with room for later worker stations.

Affected files: `admin-war-room.html`, `admin-war-room.css`, `admin-war-room.js`, `admin-analytics.html`, `scripts/prepare-public-site.mjs`, `cloudflare/bettinghub-publisher.js`, `cloudflare/kobes-checkout-worker.js`, and focused tests.

Before: the private analytics page had publishing metrics but no visual operations floor or station view. After: `/admin/war-room` uses the existing Discord admin session, reads bounded publisher receipts through an authenticated service endpoint, and shows station status, recent events and the approved calendar. Draft/editorial work without telemetry is explicitly marked unconnected. No action buttons publish content.

Verification: production site build passed; focused publisher and site-build tests passed (42/42). The full suite ran 1,313 tests: 1,294 passed, 8 failed and 11 were skipped. The failures concern ESPN evidence, Discord archive recovery, an older first-month offer, backdrop, and guide caching; none are in the changed files. A populated local WebKit render was inspected at 320px, 390px, and desktop widths, plus the signed-out state. The first mobile review found a tall header and wrong logo asset; both were corrected and the 320px and desktop renders were rechecked. This local visual check uses fixture records and does not prove the live source integration.

State: local branch only, not published. The site route and both Workers must be deployed before live data is available.
