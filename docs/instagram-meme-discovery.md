# Instagram meme discovery and editing — December 8, 2026

The requested workflow scans all 51 supplied accounts nightly, selects video posts with at least 150,000 reported views, ranks by `(likes + comments) / current followers`, gives each selected clip a betting-specific meme treatment like the two supplied @thbettinghub examples, and publishes three or four across the next day. Source engagement is not guaranteed to repeat on KBH. `view_count` can include accessible crossposted Facebook views and paid views; the score is interactions divided by the account's followers, not the percentage of followers who interacted. Saves and shares aren't available for this use through Business Discovery.

## Implemented locally

- `data/instagram/source-accounts.txt` contains the 51 requested handles. The supplied `@bigro bstyle` was interpreted as `@bigrobstyle`, supported by [this sports-betting account listing](https://betzillion.net/blog/top-betting-instagram-accounts/) and [this profile listing](https://socialauditor.io/profile/bigrobstyle); current access remains unverified.
- `pipeline/instagram-reel-discovery.js` queries Meta's official Facebook Login Business Discovery path with a bearer token supplied in the environment. It ranks only records with actual views, likes, comments and followers; records missing metrics are counted, not guessed. It reports account-level errors and pagination limits, records source permalinks, and never writes the token or provider media URL to the report. `mediaAvailable` is only a flag, not a downloaded video or publishing permission.
- `pipeline/instagram-meme-slate.js` selects up to four unique qualifying available videos, with default Phoenix slots of 9 AM, noon, 4 PM and 7 PM. It takes existing content usage as input to respect the existing four-content cap; unfilled slots remain unfilled. Items are `needs_edit`, not scheduled or posted.
- `pipeline/render-betting-meme.js` accepts an actual local clip and supplied context-specific text, renders a 1080x1920 betting meme with the clip and top/bottom text, and preserves audio when present. A generated test clip verified rendering only; it is not a source Reel or a production post.

## Meta connection and limits

The production Instagram publishing connection is configured for @thbettinghub using Instagram Login, with `instagram_business_basic` and `instagram_business_content_publish`. The official [Business Discovery endpoint](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery) is available through Facebook Login and requires `instagram_basic`, `instagram_manage_insights`, and `pages_read_engagement` (and in some Page-role cases `ads_read` or `ads_management`). The existing connection does not supply that Facebook user token. A Page/admin owner needs to sign into the Meta app and grant the required access; app review or account type may still limit results. Never paste tokens into chat or put them in source control.

Business Discovery covers public professional accounts; personal, unavailable and age-gated accounts may be inaccessible. Meta may omit `media_url` for licensed-audio videos, copyright flags, or when a reel owner disables downloads. Missing videos remain unavailable; a permalink is not a downloadable file. Meta's [content publishing documentation](https://developers.facebook.com/documentation/instagram-platform/content-publishing) requires an accessible source video and uses container creation, status checking, and publish steps.

## Still required

1. Complete Facebook Login and verify the selected Meta app, Page, permissions and token lifecycle for @thbettinghub.
2. Run a real 51-account discovery; inspect partial and unavailable sources, then verify representative view and engagement values. No real discovery has run yet.
3. Connect source media retrieval to content-aware, betting-specific text generation and actual editing. The current renderer requires supplied text; it cannot understand footage by itself.
4. Complete automatic editing and slot coordination with the existing published-content count. Nightly discovery and one-card-per-source review deduplication are implemented, but approval-ready video creation and a separate idempotent publishing path with real receipts remain. Preserve existing pick approval, story and Reel logic. Do not count a planned item as posted.
5. Verify a real edited video, provider container and publication outcome, then activate the recurring schedule. Nothing in this branch creates a schedule or publishes.

## December 8: Meta permissions and Discord review

The owner authorized adding `instagram_basic`, `instagram_manage_insights`, and `pages_read_engagement` to the existing Meta app. Meta's UI showed all three as **Ready for testing**. This does not establish an authorized Facebook Login token or verify Business Discovery, nor does it mean the development-mode app is approved for wider use.

`bot/lib/instagram-meme-review.js` prepares a private Discord card with an attachment, source, caption, and approve/deny buttons. The button digest binds the exact video bytes, caption, source, and scheduled time. The bot and database now accept a verified, staff-supplied final video for review and record one owner decision. This does not edit a source clip automatically or publish a Reel. No Discord card or Instagram post has been sent by this work.

## Nightly source scan integration

`pipeline/instagram-meme-nightly.js` is now called by the existing Render Discord bot. At 11 PM America/Phoenix it scans the configured source list once per local day and stores a sanitized report in `instagram_meme_discovery_runs` (migration 021). The database primary key prevents duplicate scans on bot restarts. The job is **off by default** with `INSTAGRAM_MEME_DISCOVERY_ENABLED=false`, and also requires `INSTAGRAM_DISCOVERY_TOKEN`, `INSTAGRAM_DISCOVERY_ACCOUNT_ID`, and the existing `DATABASE_URL`. Missing credentials produce no Meta calls or database writes. A partial or unavailable source is reported honestly; no media URL, token, video, or creative copy is stored. This job is discovery only and does not make an approval-ready Reel. The live Render service still lacks a durable Facebook Login discovery credential, so no production scan has occurred.

Migration 022 and `/meme-review` connect a **staff-supplied final MP4 and exact caption** to the existing private social approval channel. The source ID and permalink must match a candidate in a real scan from the past seven days with actual video availability and at least 150,000 observed views. A database claim prevents duplicate review cards for the same source. Kobe and Zakai alone can approve or reject; the decision checks the original bot message, channel, source and video digest, then makes a single conditional database update. Review decisions are **not publication instructions yet**: there is no generic Reel container/upload path or durable media storage, so approval records an internal decision only and posts nothing to Instagram. This command is an operator bridge for an already edited video, not a nightly automatic editing process.

## December 8: staged automatic preparation

Meta Facebook Login was authorized for the selected Betting Hub Page and @thbettinghub. A Graph Explorer test returned real public follower, view, like, and comment counts. A partial manual sample is stored locally; it is not a complete 51-account scan. A fresh extended discovery token and the Instagram account ID were saved in the Render bot's environment without deployment. A live scan using the stored token remains unverified.

The draft branch now contains guarded source-video lookup and download, bounded frame extraction, budget-gated context drafting, rendering, and an automated private-review batch. These changes require deployment, a real scan and exact Discord review receipt before they can be called live. A Discord approval records a decision only: automatic Instagram publication of an approved meme is not implemented. Missing videos and unsuitable drafts are held; no media is invented.
