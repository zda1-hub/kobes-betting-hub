# Discord invite replacement audit — November 29, 2026

Request: replace the expired free Discord invite on kobesbettinghub.com with a new permanent invite, using one value. No pricing, trial, checkout, copy or styling changes.

Before editing: `rg -n --hidden -g '!.git/**' -g '!node_modules/**' '[retired invite code]|discord\.gg/' .` found the following file and line matches in the clean `origin/main` worktree. The source has more than the roughly nine expected matches because shared header markup is repeated across static pages; operational bot code, tests, drafts and historical audit notes also refer to the old invite.

```
./404.html:1
./about.html:1
./approach.html:1
./bot/index.js:311
./bot/index.js:5381
./bot/index.js:5436
./bot/lib/calendar-editorial-review.js:11
./bot/lib/calendar-editorial-review.test.js:12
./bot/lib/calendar-education-review.js:9
./bot/lib/calendar-education-review.test.js:13
./bot/lib/free-pick-chat-card.js:81
./bot/lib/free-pick-chat-card.test.js:6
./bot/lib/free-pick-result-story.js:7
./bot/lib/free-pick-result-story.test.js:14
./bot/lib/free-pick-x.js:8
./bot/lib/free-pick-x.test.js:17
./bot/lib/free-pick-x.test.js:42
./bot/lib/free-pick-x.test.js:43
./bot/lib/free-pick-x.test.js:70
./bot/lib/instagram-story.js:69
./bot/lib/instagram-story.test.js:29
./cancel.html:12
./cloudflare/bettinghub-instagram.js:9
./cloudflare/bettinghub-instagram.test.mjs:228
./cloudflare/bettinghub-instagram.test.mjs:273
./cloudflare/bettinghub-publisher.js:1362
./cloudflare/bettinghub-publisher.js:1398
./cloudflare/bettinghub-publisher.js:382
./cloudflare/bettinghub-publisher.js:383
./cloudflare/bettinghub-publisher.js:530
./cloudflare/bettinghub-publisher.js:988
./cloudflare/bettinghub-publisher.test.mjs:126
./cloudflare/bettinghub-publisher.test.mjs:138
./cloudflare/bettinghub-publisher.test.mjs:159
./cloudflare/bettinghub-publisher.test.mjs:160
./cloudflare/bettinghub-publisher.test.mjs:581
./cloudflare/bettinghub-publisher.test.mjs:777
./contact.html:1
./content/road_to_truck.json:10
./content/road_to_truck.json:11
./content/road_to_truck.json:12
./content/road_to_truck.json:13
./content/road_to_truck.json:14
./content/road_to_truck.json:18
./content/road_to_truck.json:19
./content/road_to_truck.json:2
./content/road_to_truck.json:20
./content/road_to_truck.json:21
./content/road_to_truck.json:22
./content/road_to_truck.json:23
./content/road_to_truck.json:24
./content/road_to_truck.json:25
./content/road_to_truck.json:26
./content/road_to_truck.json:27
./content/road_to_truck.json:28
./content/road_to_truck.json:29
./content/road_to_truck.json:3
./content/road_to_truck.json:30
./content/road_to_truck.json:31
./content/road_to_truck.json:32
./content/road_to_truck.json:4
./content/road_to_truck.json:5
./content/road_to_truck.json:6
./content/road_to_truck.json:7
./content/road_to_truck.json:8
./content/road_to_truck.json:9
./creator.html:1
./docs/audits/2026-10-04-site-redesign.md:176
./docs/audits/2026-11-08-free-pick-result-and-discord-link.md:7
./docs/audits/2026-11-08-social-discord-cta.md:5
./docs/audits/2026-11-09-free-pick-x-cta.md:5
./docs/audits/2026-11-09-free-pick-x-cta.md:7
./docs/chatgpt-business-profile.md:15
./docs/chatgpt-business-profile.md:26
./drafts/calendar/editorial-drafts.json:13
./drafts/calendar/editorial-drafts.json:25
./drafts/calendar/editorial-drafts.json:37
./drafts/calendar/editorial-drafts.json:49
./drafts/calendar/education-topics.json:109
./drafts/calendar/education-topics.json:119
./drafts/calendar/education-topics.json:19
./drafts/calendar/education-topics.json:29
./drafts/calendar/education-topics.json:39
./drafts/calendar/education-topics.json:49
./drafts/calendar/education-topics.json:59
./drafts/calendar/education-topics.json:69
./drafts/calendar/education-topics.json:79
./drafts/calendar/education-topics.json:89
./drafts/calendar/education-topics.json:9
./drafts/calendar/education-topics.json:99
./education/mean-versus-median.html:1
./education/per-game-versus-per-minute.html:1
./exclusives.html:1
./faq.html:11
./faq.html:17
./free-pick.html:24
./guides/bankroll-management-for-sports-betting.html:1
./guides/how-to-choose-a-sports-betting-discord.html:106
./guides/how-to-choose-a-sports-betting-discord.html:22
./guides/how-to-choose-a-sports-betting-discord.html:49
./guides/how-to-read-betting-odds-and-line-movement.html:1
./guides/index.html:1
./guides/sports-betting-arbitrage-explained.html:1
./guides/what-a-sports-betting-writeup-should-include.html:1
./index.html:1
./join.html:1
./join.html:5
./member.html:1
./membership.html:1
./outputs/homepage-writeup-concepts-20261024/option-1-actual-context.html:19
./partner.html:3
./pipeline/run-road-to-truck.js:333
./pricing.html:1
./privacy.html:1
./proof.html:1
./recaps.html:1
./refer.html:1
./responsible-gambling.html:1
./results.html:1
./scripts/approved-audit.test.mjs:17
./scripts/bento-release.test.mjs:73
./scripts/render-editorial-calendar.mjs:17
./scripts/render-editorial-calendar.mjs:44
./scripts/render-education-calendar.mjs:40
./support.html:11
./support.html:27
./terms.html:1
./truck.html:1
./welcome.html:2
```

After: 33 current public HTML source files use `__DISCORD_INVITE_URL__`. `scripts/prepare-public-site.mjs` injects the single value in `config/discord-invite.mjs` at build time and validates that it is a direct HTTPS Discord invite. Historical docs, drafts, and non-site bot/social automation are outside this website-only change and retain their original record; they must be updated separately before reusing their old invite in future posts.

Verification: Discord API returned HTTP 200 for the new code, with guild `1215407647155683358` (Betting Hub), channel `1539061878062583848` (free-picks), no expiry and no use cap. `npm run build:site` and 15 focused tests passed. Static parse found 44 Discord links across 34 generated HTML files, all using the new URL, with no old code or build token. A local HTTP server served the generated site on 127.0.0.1:4174; browser automation loaded all 34 affected pages and found no old link or unresolved token. The browser found only the new invite in each page's Discord links.



Pages loaded in the local browser: `/`, `/join`, `/free-pick`, `/membership`, `/faq`, `/support`, `/pricing`, `/contact`, `/truck`, `/about`, `/approach`, `/cancel`, `/proof`, `/recaps`, `/results`, `/refer`, `/exclusives`, `/privacy`, `/terms`, `/responsible-gambling`, `/welcome`, `/member`, `/partner`, `/creator`, `/404`, `/managemembership`, `/education/mean-versus-median`, `/education/per-game-versus-per-minute`, `/guides`, `/guides/bankroll-management-for-sports-betting`, `/guides/how-to-read-betting-odds-and-line-movement`, `/guides/sports-betting-arbitrage-explained`, `/guides/what-a-sports-betting-writeup-should-include`, `/guides/how-to-choose-a-sports-betting-discord`.

Status: local only, not deployed. One limitation: the source-file preview script serves raw HTML and would display the build token; use the generated `.public-site` for link verification until preview is updated. No public release performed.

Follow-up: merged the separate SEO branch into this review branch, resolving three minified HTML conflicts by retaining the SEO metadata changes and the invite build token. Combined `npm run build:site` and 24 focused tests passed. The local browser followed `/refer` → `/truck` successfully through a production-style extensionless route server; both pages displayed the new invite. Still local only, with no deployment.
