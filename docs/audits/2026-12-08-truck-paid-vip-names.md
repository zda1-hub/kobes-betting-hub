# Truck paid VIP name display — December 8, 2026

Requested change: show the Discord display names behind the active paid VIP spot count on `/truck`.

Affected files: `cloudflare/name-wall.js`, `cloudflare/name-wall.test.mjs`, `truck.html`, `truck.js`, `truck.css`.

Before: production had 11 active paid VIP spots and 9 resolved Discord display names, but the public page displayed only referral-tier names. With zero qualified referrers, the name wall appeared empty.

After: the public API returns the current paid VIP names from the same D1 rows as the spot count. The page displays these names in a separate “On the truck now” section; missing or hidden names use `member #N`. Referral tiers and referral qualification remain separate. The daily card's existing no-new-names skip rule remains unchanged.

Verification: `node --test cloudflare/name-wall.test.mjs` passed 9/9, including count/name parity and hidden-name behavior. Public production and rendered layout checks pending deployment. Status: local branch only.
