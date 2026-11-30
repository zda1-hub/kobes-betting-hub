# SEO foundation review — 2026-11-29

Requested change: improve KBH website SEO without changing pricing, trial, checkout, layout, or visual design.

Affected files: `sitemap.xml`, `scripts/search-indexing.test.mjs`, `refer.html`, `referral.css`, `approach.html`, `proof.html`, and `membership.html`.

Before: the public `/truck` page was absent from the sitemap; three pages shared the same generic description; `/membership` had no canonical; and the referral page had two H1 elements when the dashboard was rendered.

After: `/truck` is listed in the sitemap and tested; the three descriptions describe their respective pages; `/membership` points search engines to `/join`; and the dashboard heading is H2 with its prior styling preserved.

Verification: `npm run build:site` passed (120 entries), all 8 focused SEO/indexing tests passed, and the local preview returned HTTP 200 for `/truck`, `/approach`, `/proof`, `/membership`, `/refer`, and `/sitemap.xml`. Each of those HTML pages had exactly one canonical in the preview and none retained the shared generic description. No production deployment is included in this branch. Browser screenshots and search-engine reindexing are not verified.

Limitations: search rankings and indexing are controlled by search engines, so this change does not establish rank improvements. The expired Discord invite is being repaired separately and is not changed here.
