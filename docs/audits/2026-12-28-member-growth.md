# Daily play, records and member growth • December 28

Local branch only. Preserve all existing checkout terms, paid entitlements and referral rules.

* index.html, free-pick.js, board.js, board.css, free-picks.html, transparency.html, sitemap.xml and scripts/prepare-public-site.mjs expose the existing public free play, approved anonymous previews and verified results. Default to no cards when previews are unavailable. No fabricated confidence fields. Player metadata updates in JavaScript. Search crawlers that skip scripts will see generic titles.
* bot/lib/public-results.js now supplies date, capper and sport aggregates. cloudflare/bettinghub-publisher.js validates totals. Publish the validator before the bot and verify the first full results refresh. Previous snapshots show totals only.
* _redirects, refer.html, referral-production.js and cloudflare/kobes-checkout-worker.js add /refer and authenticated referral metrics. Counts are tracked visits, not raw clicks. No payout changes. Check referral fragment redirects and a signed-in account on staging before release.
* capture.js, publisher and cloudflare/migrations/20261228_board_pass.sql implement a disabled one-day offer with consent and an outbox. Before enabling BOARD_PASS_ENABLED provide D1 migration, BOARD_PASS_LIMIT and BOARD_PASS_SERVICE. The service contract requires verified destination ownership, single-person redemption, idempotent delivery, consent and STOP/unsubscribe suppression, data retention controls and real content for short_board_and_day_access, verified_recap, monthly_invitation. Do not enable without these or advertise access before member-side entitlement handling works. No SMS/email delivery, checkout changes or discounts activated.
* npm run build:site and 133 focused publisher, checkout, public results and build tests passed. Chromium fixtures at 320, 390, 1250 px exercised period change and populated layouts with top header at 0 and body width equal to viewport. Local fixture-only browser checks excluded live providers and disabled capture. Screenshots in /private/tmp/kbhsite-*.png.

### Follow up verification

Moved byDay validation to normalizedPublicResults so it is preserved by the public tracker read and write path. Added a round trip test rejecting mismatched totals or extra private fields. Added the two canonical routes to scripts/search-indexing.test.mjs and populated the membership and referral DOM fixtures in scripts/plan-intent.test.mjs and scripts/referral-presentation.test.mjs. Full test run passed 1470, skipped 11. Web changes are local pending release.
