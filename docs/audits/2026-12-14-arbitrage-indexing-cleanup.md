# Archived arbitrage guide indexing cleanup

Requested change: KBH no longer offers arbitrage, yet Search Console showed most impressions for arbitrage terms and the live guide still described Discord arbitrage alerts.

Affected files: `guides/index.html`, `guides/sports-betting-arbitrage-explained.html`, `sitemap.xml`, `welcome.html`, `guides/how-to-read-betting-odds-and-line-movement.html`, and `scripts/search-indexing.test.mjs`.

Before: the learning hub promoted the guide, the sitemap and collection schema listed it, and the guide claimed KBH sends arbitrage alerts to members.

After: the learning hub and sitemap omit the guide. The legacy URL remains available as an archived educational page with an explicit noindex directive and a notice that KBH no longer offers arbitrage alerts. The inaccurate alert section, member welcome link, and odds-guide cross-link are removed. Other offerings and checkout are unchanged.

Verification: targeted indexing test and public site build; live verification remains pending release. Search Console reporting and removal from Google's index may lag recrawl.

Status: branch only, not published.

Follow-up verification: `node --test scripts/search-indexing.test.mjs` passed 4/4, `npm run build:site` produced 124 entries, and `node scripts/check-public-seo.mjs` passed for 25 sitemap pages. The broad test suite could not complete in this checkout because its existing `sharp` dependency is missing. No unrelated tests or production state were changed.
