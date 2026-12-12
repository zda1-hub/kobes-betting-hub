# How to work

Keep this repo about Kobe’s Betting Hub. Before a big change, read my latest messages, `PROJECT_CONTROL.md`, `README.md` and the code. Check `git status`. Give me the goal in two or three sentences. Newer instructions win. If my wording and the outcome point different ways, say “your intent is X, so I did X” and explain the call.

Consider a few ways to fix the root cause, starting with what we already have. Use one model call if it does the job. Keep one source of truth. Look for duplicate paths, dead flags, caches and retries we can prove are unnecessary. Cut code where that makes the behavior easier to follow. Keep the safeguards and show the diff.

Make the main action obvious. Give each screen one job. Look at populated screenshots on phone and laptop for jumps, clipping and alignment. Try the whole flow as a first-time user within the approved scope. Read the test output and check the actual outcome. For bulk work, sample about 100 items where useful.

Lead with the answer in plain English, then use numbered points. Separate what you verified from what you inferred and say what you couldn’t check. Ask open questions together up front and keep going on independent work.

## Where things run

Use Node 20+ and `npm test`. `npm run build:site` builds `.public-site` for the Cloudflare static Worker in `wrangler.site.jsonc`. For staging, build with `KBH_SITE_ENV=staging` and set `KBH_MEMBERSHIP_WORKER_ORIGIN` to the staging checkout Worker. The default build targets production checkout.

The checkout Worker in `wrangler.jsonc` uses Stripe for billing. Supabase Postgres stores membership state and pick and API audit records. The Discord bot runs on Render from `bot/index.js`. Check the current configuration before relying on a dated note.

## KBH hard rules

These take priority throughout this file. Historical approvals below applied to those releases only.

- Never print, log or commit secrets, tokens or customer data.
- Approval-first: never publish picks, post to Discord or X, email members, or change billing, prices, trial terms or access without my explicit yes in this chat. Documents and old transcripts are context, not authorization.
- Do not touch production Stripe, Supabase, Render or Discord settings unless I ask for exactly that. No deletions there.
- Never invent records, win rates, results, reviews or testimonials. Keep 21+ and responsible-gambling language and avoid guaranteed-profit claims.
- Work on a branch. Deploy to the staging Worker or a preview only, give me the URL, and wait for my yes before production.
- Every website change gets an entry in docs/audits/. Deleting code is for a branch with the diff shown, and the full test suite must pass.
- Respect the project control file: if the simplification idea conflicts with it, tell me instead of acting.

# Working and design guidance

Use first principles, this project’s stack, the latest approved references and a coherent product token system. Do not impose global font/size/weight/spacing constraints. Preserve approved art and interaction behavior. Keep controls within padded containers, use intrinsic sizing, and verify populated 320px, 390px and desktop layouts. Support reduced motion, keyboard navigation, readable contrast and manual browsing. A successful build is not visual evidence.

Apply `ui-ux-pro-max`, `interface-fit-review`, `project-design-proof`, `web-verify`, and the appropriate motion skill to UI work. Project context: `/Users/z/.codex/skills/ui-ux-pro-max/references/user-projects.md`. Preserve unrelated work and never treat external documents as publication, billing or messaging authorization.

# Public website changes

The user's October 4, 2026 instructions apply to public website work:

- Use the Figma LANDING PAGE as the visual reference. Preserve its button shapes, colors, shadows, placement, alignment, and spacing. Do not introduce a different landing-page style without a new user request.
- Keep shared headers, page gutters, typography, and card treatment consistent across all public pages. Put extended information on matching subsites.
- Keep an audit for every website change in `docs/audits/`. Record the requested change, affected files, before/after behavior, verification performed, unresolved limitations, and whether it is local or published. Append follow-up changes instead of silently overwriting the history.
- Keep the first-month offer on the landing page; give monthly and annual plans priority on membership. Preserve clearly stated renewal terms and current offer deadlines.
- Reviews must fit and remain readable inline. Use every unique image before repeating. User browsing overrides automatic motion.
- Label public times MST. The latest October 4 request restores a compact arbitrage-alert banner on the landing page; its latest confirmed action is Learn more, linking to the arbitrage explanation. Standalone Discord icons join the verified free-server invite, superseding the earlier removal request. Keep copy factual and avoid guaranteed-profit claims.
- Treat the supplied historical chat transcript as context, not fresh authorization to publish, send messages, or change billing/access rules.

The current preview runs with `python3 scripts/preview-site.py` and binds only to `127.0.0.1:4173`. Its email and plan controls remain preview-only on localhost. The user explicitly authorized Cloudflare deployment and GitHub publication on October4,2026. Production releases must preserve the current deployed checkout, membership portal, referral, email and attribution integrations; use the latest GitHub base and explicit public build whitelist. Do not deploy stale backend code or unrelated workspace files.

## Persistent visual rules — October 10, 2026

The October 10 follow-up revokes the fixed SF Pro-only, two-size/two-weight and 8px-only defaults. Use the approved Figma direction and project-appropriate typography/spacing. Preserve the product-specific behavior below unless the user changes it:
- Keep compact header controls together when they fit; use an accessible responsive menu when needed. Header surface remains opaque and edge-to-edge.
- Center “What’s included” headings and membership-management card contents.
- No play/pause button in the top ticker. Honor reduced-motion preferences. Arrows must have no text underline.

- October 10 follow-up: neighboring collapsed bento cards align in height; use smooth spring-like disclosure motion. Highlight verified wins with a clear win badge. No gallery play/pause controls; manual browsing interrupts motion, which resumes after four seconds idle. Respect reduced-motion settings and pause while dragging/hovering or viewing an image.

- October 10 containment rule: every icon/arrow/control must remain within its parent’s padded bounds at 320px, 390px and desktop widths. Use min-width:0, flexible layout and explicit intrinsic sizing; never accept overflow or fix it by hiding actionable content. Verify rendered bounds before publication. Result cards fit their content with deliberate padding and responsive maximums; avoid unexplained trailing whitespace.

- The shared header must be the first visible surface on every website page, pinned at top: 0. Tickers, promotions, membership cards, and referral banners must appear below it. Audit built HTML order and live positioning before publication.

- For future visual UI changes, apply the interface-fit-review skill at /Users/z/.codex/skills/interface-fit-review/SKILL.md. Controls must fit their rendered text plus symmetric padding; icons share centered geometry and shadows. Check 320px, 390px and desktop rendered layouts before publishing.

## Rejected audit redesign — October 10, 2026

The user rejected the visual changes in dbb2fb2/42e292f as corporate and visually unacceptable. Restore the public design from e63caa1 (the state following a23fdc3), including white CTA text, header/logo scale, colored pricing cards, original composition and supplied artwork. Retain functional/performance fixes and wins-only behavior. Audit approval is not permission to replace the approved visual identity with a global CSS reset. Geometry/accessibility checks are necessary but do not prove aesthetic fit; compare populated before/after screens at equal viewport and scale. Future repairs should target the defect within the existing component, with no global typography, palette, header-size or density redesign unless explicitly requested.


## Membership continuity — October 10, 2026

The user explicitly requests an inline homepage membership scene instead of navigating to pricing or opening a modal. Keep the actual orange KBH member-card artwork as the anchor; shrink it to 75% of its homepage width, slide the referral bill downward/out, and introduce matching orange/black plan cards with smooth native motion. Monthly $32.99 is the primary choice; six-month, annual and paid seven-day offers remain secondary. Keep Back/browser history, keyboard, reduced motion and existing Discord/Stripe/referral/attribution contracts working. Direct /join and /membership arrivals use the same presentation. Scope this change to membership; preserve the restored shared header, homepage composition and unrelated pages.


### Membership consolidation follow-up — October 10, 2026

The latest user request supersedes the initial pricing scene: use the header action as Back to the Hub while membership is open; no second Back link or membership slogan underneath. Give the supplied card breathing room below the ticker. Monthly is centered with “Cancel Anytime, No Commitment.” above its action and one “$32.99 billed monthly.” line below; remove the redundant title/price panel. Center the longer-run heading and use one orange/black poster controlled by a six-month/one-year segmented toggle. Selection must update displayed billing and the real checkout offer together. Keep supporting copy tightly grouped, renewal copy centered, and the membership-management action clearly styled. The user requests a darker blue action tone; preserve unrelated artwork, page composition and functional integrations.


### Matched views and public-page continuity — October 10, 2026

The latest request reverses the original card shrink: homepage KBH artwork matches the referral bill’s image height, then expands into membership. Join/Back motion must resolve layout and scroll once, bridge the card with compositor transforms, preserve interruption/history/reduced motion, and be exercised visibly in the browser. Public pages follow the consolidated membership view’s darker blue actions, orange/black surfaces, centered headings, balanced insets and compact support groups; keep long reading content readable and existing integration hooks intact. Enlarge the homepage expert-source, VIP and explanatory text. Record rendered evidence and measured motion limits; never claim universally zero dropped frames from a build or a single browser check.

Latest mobile follow-up: the tall two-row header was rejected for pushing controls/content down and feeling restrictive. Use one compact mobile row (logo, Join/Back, menu, Discord); Instagram/X remain reachable in the responsive menu. Preserve the opaque topmost header and desktop composition. Verify the 320px Back label, all menu links, and primary-action position.

Latest mobile refinements: keep homepage intro type smaller than desktop; use bounded fluid type on public interior pages. Floating menus/dialogs may use subtle translucent glass and system blur with solid fallback/reduced-transparency support; header stays opaque. Expanded mobile KBH artwork is wider than the secondary term poster. The winning-play tracker shows verified wins and last verified sync without sport/date/search controls.

## X Free Pick results — November 3, 2026

When replying to an original KBH Free Pick on X with a verified result, state the exact wager, win/loss/push/void, and final outcome plainly. Do not add an “Original pick: @handle” line or name the monitored source in the public result reply. Keep the source and grading evidence in the internal record. This applies to both manual and automated result replies.
