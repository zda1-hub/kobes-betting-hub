# January paid goal and signup fixes

December 12, 2026 · Local follow-up to the organic search branch · Unpublished

## Request

Make progress toward 1,000 active paid subscriptions by January 31, 2027 measurable and remove avoidable friction between landing pages, plan selection and Discord setup. Preserve existing membership rules, commercial terms, public design and user choice.

## Changes

- `admin-analytics.html`, `admin-analytics.js`, `admin-analytics.css` — the private report previously used December 31 and assumed the count and time were available. The January goal link opens the report with active paid subscriptions, gap, full Phoenix days remaining after today, required net daily pace, recent pace and the next milestone. The last day, missing data, reaching the goal and a closed reporting window each have explicit states.
- `pricing.html`, `membership-scene.js` — the starter and longer-plan actions previously landed on monthly. They now focus the appropriate plan controls and show the terms. Referral, offer, checkout and return flows keep precedence. The visitor must still select checkout.
- `analytics.js` — distinguish annual interest from six-month interest and stop counting the Back action as another signup click.
- `support.html`, `sitemap.xml` — explain how to finish the existing Discord connection from the private welcome link and avoid a second purchase. Update the support modification date.
- `index.html`, `join.html`, `membership.html`, `scripts/prepare-public-site.mjs` — refresh references to the updated scripts in the public build.
- `scripts/admin-growth-target.test.mjs`, `scripts/plan-intent.test.mjs` — cover target math, dates, unavailable values, plan navigation and analytics.

## Local verification

- The site build passed and the SEO check covered 26 sitemap entries.
- Full test run across the bot, pipeline, Cloudflare and scripts reported 1,418 passing, 11 skipped and zero failures.
- Local Chromium checks covered 320px, 390px and 1440px layouts, including normal and reduced motion. Inspected populated mobile and desktop views, focus and placement after plan navigation, term selection, support copy, the signed-out state and simulated private dashboard states. Rechecked unavailable labels at 320px after the fit adjustment.
- Five tagged campaign samples resolved to built pages and retained their source and campaign through Join using local browser stubs and the server attribution normalizer. Declining analytics left the test event stream and storage empty.

## Limits

No production release, data migration, account change, live transaction, public campaign or live attribution test. Private examples and campaign planning data remain outside the repository. No rank or subscription increase has been established. Review the current upstream state and normal release checks before publishing. Verify the deployed page, tracking and private report after an authorized release.
