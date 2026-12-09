# Truck paid-name display and homepage arbitrage copy — December 8, 2026

Requested: show the owner-confirmed Discord names Asalz and n4s in the two currently unlinked paid truck slots, then remove landing-page arbitrage mentions. The paid count remains Stripe-backed and unchanged.

Affected: `pipeline/name-wall-sync.js`, `cloudflare/name-wall.js`, migration 015, their tests; `index.html`, `membership-scene.js`, `free-pick.js`.

Before: `/truck` showed spot 11 of 200 with 9 Discord names and 2 numbered placeholders. The homepage promoted arbitrage in a banner, Free Pick VIP text, the inline membership scene and Kobe's note.

After: the nightly sync checks the two owner-confirmed Discord accounts still hold the website VIP role and sends their current display names to a separate public-alias table. It does not attach either ID to an unlinked Stripe customer. The aliases display only when their count exactly matches unlinked paid slots; role loss, paid-count changes and `/wallhide` fall back to a numbered placeholder. The homepage removes the arbitrage banner and Kobe note item and uses copy without arbitrage in the inline membership scene and Free Pick fallback. Join/membership pages keep their existing copy pending the subscription decision.

Verification: targeted wall tests (13 passed), full suite (1,337 passed, 11 skipped, zero failed), public site build (123 entries), and populated Chromium checks at 320px, 390px and 1440px. Opening the inline membership scene showed no arbitrage copy and no horizontal overflow at all three widths. Live `/truck` and homepage checks remain for deployment.

Release state: local only until migration and Worker/site deployments complete. No billing, referral payout, membership or arbitrage bot behavior changed.

## Follow-up verification

PR #546 merged as c020374 on December 8 MST. Production D1 accepted migration 015 before the publisher Worker deployed as version 15e9e797. The Render truck cron deployed the same merge, completed its 04:40 UTC run, and synchronized the owner-confirmed aliases. The public wall API returned spot 11, 11 paid names, Asalz and n4s, and a 04:40:28 UTC verification timestamp. This confirms display names, not Stripe customer-to-Discord identity mapping.

The Cloudflare site Worker deployed as version 23e1b369. Live homepage HTML no longer contains arbitrage or arb-alert text. Live Chromium at 320px, 390px and 1440px opened the inline membership scene with zero arbitrage text and no horizontal overflow. The live `/truck` page rendered spot 11 of 200 and all 11 names at the same widths. The public domain uses the Cloudflare site Worker; the GitHub Pages workflow also succeeded but does not serve the custom domain.
