# KBH landing page refresh | December 12, 2026

## Scope and release

Dec 12 request for a clearer homepage, existing trial and card, working responsive UI, and better search discovery. Work started on codex/kbh-visual-dec12 at 4130e86. Before editing, live homepage HTML matched the normal build byte for byte. Changes are on the [staging site](https://kobes-betting-hub-staging.kobedirwin.workers.dev/), version 6dffb7e6-a9b4-4dc8-b8f4-c9a9aa5a0d2e. Production is unchanged.

## Before and after

- index.html, home-landing.css, home-writeup-proof.css and hub-slip-backdrop.js replace the background collage and two-level desktop header with one visible H1 from existing copy, one row of header actions, the original KBH card and the exact trial and renewal line. The banner uses the existing consent controls and takes up space beneath the hero. Removed the obsolete hub-slip-backdrop.css. Free Pick, membership and the writeup now share spacing and type rules.
- assets/fonts contains the Inter Latin variable subset from @fontsource-variable/inter 5.3.2 with its license. Four 212×459 WebP derivatives in assets/slideshows/slips replace 15 eager instances of four PNG files. The originals remain unchanged. Referral art and slip previews appear below the main content.
- scripts/prepare-public-site.mjs preserves rule order and bundles 14 homepage stylesheet requests into one fingerprinted file. Shared pages keep their existing CSS. Direct homepage links expose Free Pick, results, proof, and the odds, Discord and writeup guides. The bankroll, odds, and writeup guides link to the canonical guide index. _headers targets only the two alternative workers.dev hostnames for noindex. The production domain remains eligible for indexing.
- Staging originally failed public feed reads due to cross-origin restrictions. wrangler.site.jsonc and cloudflare/site-staging.mjs limit the staging bridge to the three existing public preview GET paths. It supplies no credentials, query strings, session headers, email submissions or tracking to the publisher. The two production feed scripts remain byte-identical to source. Production has no new runtime handler.
- During a preview update a concurrent test rebuilt the default output and briefly left staging configured with the production checkout origin. No checkout was opened. Restored staging, then isolated .public-site-staging from .public-site in the build, Wrangler config and .gitignore. A production build can no longer overwrite that staging folder. The final preview uses the staging checkout origin.
- scripts/bento-release.test.mjs checks that the complete shared CSS is included in the homepage bundle and that other routes still use site.css. scripts/hub-slip-backdrop.test.mjs and scripts/home-refresh.test.mjs cover the strip, trial text, heading, noindex boundaries, separate builds and the staging GET allowlist.

## Verification

Mobile Lighthouse on this machine, same CLI and Chromium. These are individual lab runs. The supplied reference run reported 72 performance and 7.1s LCP.

| Measure | Live before | Staging after |
| --- | ---: | ---: |
| Performance | 54 | 97 |
| Accessibility | 100 | 100 |
| Best practices | 96 | 100 |
| SEO | 100 | 69 |
| Largest Contentful Paint | 12.3s | 1.8s |
| Layout shift | 0.502 | 0.029 |
| Network transfer | 2,292 KiB | 469 KiB |

The staging SEO audit failed only the deliberate crawler exclusion. A separate SEO-only Lighthouse run on the localhost production-format build scored 100. All 26 production-format sitemap URLs passed node scripts/check-public-seo.mjs. These checks do not predict search positions.

- npm run build:site and the staging build both passed. The full suite passed with 1,400 successes and 11 skips. Asset comparison and git diff --check passed.
- Chromium at 320, 390, 900 and 1440 pixels tested fresh consent, declining tracking, keyboard menu and Escape focus restoration, Join, plan selection, Back in the header and browser, pick disclosure, proof expansion on mobile, Kobe’s message, slip loading and sticky header. Measured control overflow, page overflow and JS exceptions were zero for the tested states. Normal motion at 390 and 900 and reduced motion at 320 and 1440. Public preview gate and results returned 200. The gate reported no current pick at test time. Screenshots were reviewed locally and shared separately.
- Join targets /join and opens the inline membership view. The preview configuration points at https://kobes-betting-hub-checkout-staging.kobedirwin.workers.dev. No purchase, Stripe handoff, email submission, analytics acceptance or live posting tested. Checkout, pricing, trial, social destinations, consent and analytics scripts, results data and responsible-gambling copy are unchanged.
- Build for the separate staging target with `KBH_SITE_ENV=staging KBH_MEMBERSHIP_WORKER_ORIGIN=https://kobes-betting-hub-checkout-staging.kobedirwin.workers.dev npm run build:site`. Check the output and use `wrangler deploy --config wrangler.site.jsonc --env staging --keep-vars --dry-run` before uploading the preview. A production release requires owner approval.
