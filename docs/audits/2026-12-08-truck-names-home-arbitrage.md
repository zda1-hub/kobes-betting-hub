# Truck paid-name display and homepage arbitrage copy — December 8, 2026

Requested: show the owner-confirmed Discord names Asalz and n4s in the two currently unlinked paid truck slots, then remove landing-page arbitrage mentions. The paid count remains Stripe-backed and unchanged.

Affected: `pipeline/name-wall-sync.js`, `cloudflare/name-wall.js`, migration 015, their tests; `index.html`, `membership-scene.js`, `free-pick.js`.

Before: `/truck` showed spot 11 of 200 with 9 Discord names and 2 numbered placeholders. The homepage promoted arbitrage in a banner, Free Pick VIP text, the inline membership scene and Kobe's note.

After: the nightly sync checks the two owner-confirmed Discord accounts still hold the website VIP role and sends their current display names to a separate public-alias table. It does not attach either ID to an unlinked Stripe customer. The aliases display only when their count exactly matches unlinked paid slots; role loss, paid-count changes and `/wallhide` fall back to a numbered placeholder. The homepage removes the arbitrage banner and Kobe note item and uses copy without arbitrage in the inline membership scene and Free Pick fallback. Join/membership pages keep their existing copy pending the subscription decision.

Verification: targeted wall tests (13 passed), full suite (1,337 passed, 11 skipped, zero failed), public site build (123 entries), and populated Chromium checks at 320px, 390px and 1440px. Opening the inline membership scene showed no arbitrage copy and no horizontal overflow at all three widths. Live `/truck` and homepage checks remain for deployment.

Release state: local only until migration and Worker/site deployments complete. No billing, referral payout, membership or arbitrage bot behavior changed.

## Follow-up verification

Pending.
