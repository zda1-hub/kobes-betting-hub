# Graded free picks archive

Requested organic search coverage of daily free picks and outcomes. The original Free Pick page gates the current selection and Recent Wins shows selected wins only. Both now link to a separate searchable archive without changing either feed or access policy.

Files include free-pick-archive.html, free-pick-archive.css, free-pick-archive.js, free-pick.html, results.html, scripts/prepare-public-site.mjs, wrangler.site.jsonc and cloudflare/free-pick-archive.mjs plus its test.

The production site Worker reads published free pick originals paired with published X final replies in publisher D1 on each archive request. Only date, wager, result, outcome and public X links enter the page. Arizona posting dates group the daily pages. The archive excludes unpublished picks, unmatched originals and incomplete updates. Of 46 published pairs checked, 45 included explicit final grades across 38 dates, including 17 losses. The static fallback is a Dec 21 snapshot. Dynamic links and the separate free-pick-sitemap.xml require the production Worker. A missing feed returns HTTP 503 rather than an empty record. Public results are partial and should not be used to infer a full record.

Local verification passed the public build and three archive tests. Chromium at 320, 390 and 1280 px matched viewport widths on the list and daily page. Searching Chase matched the Dec 20 posted pick, an unmatched search displayed guidance, and the date link opened the corresponding daily page. Publication and Google indexing were not verified in this local audit.
