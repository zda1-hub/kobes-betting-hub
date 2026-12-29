# Verified highlights

Set VIP_FEED_URL on the existing picks worker to the companion HTTPS origin plus /api/ingest. Configure the same random VIP_FEED_TOKEN on both services. Keep the file next to PICK_LOG_PATH called vip-feed-receipts.json on persistent storage. One worker should own that file. No token or URL means no export. Discord release controls are separate.

The worker scans the existing approved, published, deduplicated pick log and canonical wager results once a minute. It checks for individual settled decisions, source URLs from recognized official hosts and a numeric final result. It never grades a second time. Missing or conflicting evidence is held. Correct results at the canonical ledger and let the next scan reconcile the card.

Both the main announcement and category copy use the same saved PNG. Winning-card IDs come from the wager, source and category, so retries and regeneration do not reset their clock. The initial attempt records the timestamp before network I/O to tolerate ambiguous delivery. Older than 36 hours at first discovery is held. Underlying records stay in the original ledger.

A hot streak needs three straight wins. Unresolved picks break a run. Pushes and voids do not advance one. A trend needs four in five or better on identical tracked terms over distinct dates, with the latest graded play won, using up to ten decisions. Results describe tracked picks, not a player's entire game log. Top sport and market need at least five decisions. Unit totals remain unknown unless every decision has documented unit inputs.

For licensed artwork place transparent PNGs in VIP_MEDIA_DIR using the SHA256 hex digest of the JSON string of the pick ID as the filename stem, then .player.png or .team.png. The shared poster canvas uses the original KBH crown and an expanded text panel if neither exists. Use Regenerate after adding an asset. The image library and player matching are operator-supplied. A failed image render or upload retries on subsequent scans. Inspect logs for the affected ID.

VIP trend search covers up to 2,000 recent verified line groups. It separates alternate thresholds. Search matches selection, league, market and recent matchup text. Open a line to see up to ten decisions including odds when recorded. No live sportsbook feed is implied.

Local tests used ledger fixtures, injected transport failures and Sharp PNG rendering. The isolated React component passed Chromium checks at 320, 390 and 1280 pixels with test data. Live credentials, final grading cadence, delivery and deletion on an actual Discord channel still need operational verification.
