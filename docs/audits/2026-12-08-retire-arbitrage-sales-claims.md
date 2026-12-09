# Retiring arbitrage sales claims — December 8, 2026

Requested context: owner canceled the Odds API 20K renewal, with access ending December 27, 2026, and asked to remove arbitrage promotion. Homepage promotion was removed and published in PR #546. This follow-up prepares removal of remaining VIP sales claims before new memberships extend beyond the access period.

Affected: `join.html`, `faq.html`, `about.html`, `free-pick.html`, `membership-scene.js`, `guides/how-to-choose-a-sports-betting-discord.html`, the publisher's VIP trial email copy, the checkout VIP onboarding DM, and the Discord welcome and trial notice copy.

Before: those pages and messages described arbitrage alerts or tools as an ongoing VIP benefit. After: the same membership sections describe expert plays, writeups, sport-specific channels, and community without promising arbitrage; the standalone educational arbitrage guide remains available. Pricing, checkout, and other claims are unchanged.

Verification: `npm run build:site` built 123 entries; the public SEO, search indexing and membership checkout tests passed 22/22; the publisher, Discord welcome, and VIP trial notice tests passed 47/47; `git diff --check` passed. The local `/join`, `/faq`, and `/free-pick` pages were opened at 320px, 390px, and 1440px: all had document width equal to the viewport, and none rendered arbitrage sales copy. The 390px membership view was also visually inspected. No subscription or bot setting is changed by this copy-only branch. Release state: local, awaiting coordinated merge after Instagram review verification.
