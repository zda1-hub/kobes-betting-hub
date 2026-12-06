# Content War Room — December 6, 2026

Requested: build a shared visual KBH operations room based on the supplied video, with room for later worker stations.

Affected files: `admin-war-room.html`, `admin-war-room.css`, `admin-war-room.js`, `admin-analytics.html`, `scripts/prepare-public-site.mjs`, `cloudflare/bettinghub-publisher.js`, `cloudflare/kobes-checkout-worker.js`, and focused tests.

Before: the private analytics page had publishing metrics but no visual operations floor or station view. After: `/admin/war-room` uses the existing Discord admin session, reads bounded publisher receipts through an authenticated service endpoint, and shows station status, recent events and the approved calendar. Draft/editorial work without telemetry is explicitly marked unconnected. No action buttons publish content.

Verification: production site build passed; focused publisher and site-build tests passed (42/42). The full suite ran 1,313 tests: 1,294 passed, 8 failed and 11 were skipped. The failures concern ESPN evidence, Discord archive recovery, an older first-month offer, backdrop, and guide caching; none are in the changed files. A populated local WebKit render was inspected at 320px, 390px, and desktop widths, plus the signed-out state. The first mobile review found a tall header and wrong logo asset; both were corrected and the 320px and desktop renders were rechecked. This local visual check uses fixture records and does not prove the live source integration.

State: local branch only, not published. The site route and both Workers must be deployed before live data is available.

## Deployment follow-up — December 6, 2026

PR #525 merged as `4ec45f0`. Deployed publisher Worker version `1d78c845-1b75-43c9-881f-2c84de448e35`, checkout Worker version `14035165-f331-4e04-890d-8a63f01bb3d0`, and site version `3827c3da-c018-4124-b501-aef60d20a5d4`. The page returned HTTP 200 at `https://kobesbettinghub.com/admin/war-room`; the checkout and publisher private endpoints returned HTTP 401 without credentials. Production publisher D1 contains all five queried receipt tables, with 13 calendar, 157 X queue, 18 Reel delivery, 26 result story, and 47 truck-log records at verification time. The public Free Pick receipt reported the Instagram connection and Reel delivery as expired, so the dashboard will show that problem until the owner reconnects Instagram. A live signed-in screenshot and private service-binding response remain unverified pending an admin browser session.
