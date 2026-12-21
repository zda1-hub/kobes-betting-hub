# December 21 — SEO, answer search and AI discovery pass

## Request and scope

Apply the useful parts of the linked SEO/AEO/GEO checklist to the current KBH website without changing checkout, pricing, pick posting or the approved visual design.

The second linked post describes topic-focused content, studying source queries, crawler access and measurement. The account's claimed AI traffic is not a KBH result and was not independently verified. KBH already allows OAI-SearchBot in `robots.txt` and exposes the two sports guides as HTML. A crawler request alone cannot prove a ChatGPT citation, organic visit or paid signup. Keep the original source links and factual worked examples in those guides. Do not generate an AI-only duplicate of the pages or a batch of generic posts.

## Findings and changes

- The public build already ships crawlable HTML, HTTPS URLs, a robots file that permits Googlebot and OAI-SearchBot, canonical URLs, a sitemap, a custom 404, About, Contact and Pricing pages, and original NBA/NFL explanation pages. These are existing foundations, not new work in this pass.
- The two December 20 sports guides were in the sitemap but missing from the exact sitemap regression test. Added both routes so a future accidental removal or canonical mismatch is checked.
- The guide collection's structured data omitted those two guides. Added them to `hasPart` to make the collection and its visible guide links agree. This does not imply a special AI-search rich result.
- Added an existing KBH image and X summary card metadata to both guides. This controls their shared-link preview, not their organic rank.
- The FAQ's generic title and description did not identify the questions it answers. Updated those tags to describe free Discord access, VIP, the 2-day trial, monthly billing and cancellation. No offer or body copy changed.
- Corrected About and Contact sitemap dates using the latest committed changes to those pages. The FAQ date reflects this pass. Did not advance dates on unchanged pages.

## Measurement and remaining limits

Do not report a search position from an unauthenticated results page. Review the verified Search Console property with equal 14-day date windows, split branded from nonbranded queries, and record impressions, clicks, CTR and position by page and query. Track organic visits, free-Discord joins, trial starts, first paid invoices and active VIP separately. Search Console access was not verified in this pass, so no current rank or AI citation is claimed.

The checklist's backlink, review and third-party mention items require genuine external evidence. Do not fabricate reviews, citations, author credentials, dates or performance statistics. Google says AI search uses the same search foundations and does not require special AI schema.

Source guidance: https://developers.google.com/search/docs/fundamentals/ai-optimization-guide . Google says `llms.txt` and AI-only text files do not improve Google Search visibility; this pass did not add them.

## Verification and release status

Run `npm run build:site`, `node scripts/check-public-seo.mjs`, and `node --test scripts/search-indexing.test.mjs scripts/check-public-seo.test.mjs`. Check the built title, description, canonical, structured data and share metadata for each affected page. This change is local until merged and deployed; production indexation and rankings require later verification.
