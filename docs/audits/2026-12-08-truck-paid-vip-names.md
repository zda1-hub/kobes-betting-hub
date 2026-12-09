# Truck paid VIP name display — December 8, 2026

Requested change: show the Discord display names behind the active paid VIP spot count on `/truck`.

Affected files: `cloudflare/name-wall.js`, `cloudflare/name-wall.test.mjs`, `truck.html`, `truck.js`, `truck.css`.

Before: production had 11 active paid VIP spots and 9 resolved Discord display names, but the public page displayed only referral-tier names. With zero qualified referrers, the name wall appeared empty.

After: the public API returns the current paid VIP names from the same D1 rows as the spot count. The page displays these names in a separate “On the truck now” section; missing or hidden names use `member #N`. Referral tiers and referral qualification remain separate. The daily card's existing no-new-names skip rule remains unchanged.

Verification: `node --test cloudflare/name-wall.test.mjs` passed 9/9, including count/name parity and hidden-name behavior. Public production and rendered layout checks pending deployment. Status: local branch only.

Release follow-up: PR #544 merged as `094c926`. Deployed the publisher Worker with `--keep-vars` as version `780e7cb9-d3e4-4048-95c4-4aadbf356340`, then the public-site Worker as version `2a4aa8ca-1d07-4496-91ec-9128b0406df9`. Live `/truck` returned 200 and the live browser showed spot 11 of 200 with 11 rendered paid VIP names/slots. The production API returned 11 names for 11 spots, including two numbered placeholders and zero qualified referral-tier rows. The local populated desktop layout was reviewed; 320px and 390px viewport visual checks were unavailable in the connected browser. Status: published.
