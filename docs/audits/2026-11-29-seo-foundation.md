# SEO foundation review — 2026-11-29

Requested change: improve KBH website SEO without changing pricing, trial, checkout, layout, or visual design.

Affected files: `sitemap.xml`, `scripts/search-indexing.test.mjs`, `refer.html`, `referral.css`, `approach.html`, `proof.html`, and `membership.html`.

Before: the public `/truck` page was absent from the sitemap and had no internal links from indexed pages; three pages shared the same generic description; `/membership` had no canonical; and the referral page had two H1 elements when the dashboard was rendered.

After: `/truck` is listed in the sitemap and linked from `/refer`; the three descriptions describe their respective pages; `/membership` points search engines to `/join`; and the dashboard heading is H2 with its prior styling preserved.

Verification: `npm run build:site` passed (120 entries); `node scripts/check-public-seo.mjs` passed for all 26 sitemap URLs; focused SEO/indexing tests passed. The local preview returned HTTP 200 for `/truck`, `/approach`, `/proof`, `/membership`, `/refer`, and `/sitemap.xml`. All sitemap pages had a title, one description, one matching canonical and one H1; schema JSON parsed; no indexed page image lacked alt text; and a local link audit found no broken internal links. The live `/truck`, `/refer`, and `/join` returned HTTP 200 with matching canonicals and no noindex headers at audit time. No production deployment is included in this branch.

Limitations: browser screenshot checks and Core Web Vitals field measurements were unavailable in this worktree; transfer size alone cannot establish LCP, CLS, or INP. Search rankings and indexing are controlled by search engines, so this change does not establish rank improvements. The expired Discord invite is being repaired separately and is not changed here.
