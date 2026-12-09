# Sitemap freshness — December 8, 2026

Requested context: the owner asked why KBH is not ranked first in search. Read-only review found the sitemap's homepage, Free Pick, and truck update dates lagged actual December 8 edits. This change corrects only those three `<lastmod>` dates; it does not assert a search ranking or modify page copy.

Affected file: `sitemap.xml`. Before: homepage 2026-10-24, Free Pick 2026-10-14, truck 2026-11-29. After: each says 2026-12-08, matching the published substantive changes. Other URLs keep their prior dates because their modification dates were not verified here.

Verification: run site build and sitemap validator, then check the deployed sitemap on `kobesbettinghub.com`. Search position and recrawl remain unverified without Search Console query data.

Release state: local until the sitemap Worker asset is deployed.
