# Instagram account rename — December 6, 2026

## Request and affected files

The owner confirmed that the official Instagram account is now `@thbettinghub`. The separate Instagram Worker previously required `@kobebettinghub`, and public site Instagram links still pointed to that former handle. This change updates `cloudflare/bettinghub-instagram.js`, its focused tests, and the Instagram links in public HTML pages. No publishing schedule, pick logic, payment, or access rules changed.

## Before and after

Before: OAuth rejected the renamed account, while the dashboard showed an expired Instagram connection. Public Instagram buttons led to the old handle.

After: OAuth and read-only identity checks require `@thbettinghub`. The Worker keeps the prior D1 storage key and encryption associated data so the existing encrypted row remains readable; a reauthorization must still have the pinned provider account ID. Public buttons lead to `https://www.instagram.com/thbettinghub/`.

## Verification and publication state

Focused connector tests: 39 passed, including the renamed account reauthorization and account-ID mismatch rejection. `npm run build:site` prepared the production whitelist. A source search found no old public Instagram URL outside historical docs/artifacts. Live OAuth reconnection and Reel delivery must be checked after deployment; passing tests alone does not prove the token is valid.

This audit begins as a local branch change. Record production versions and live checks here after deployment.

## Production follow-up

PR #527 merged as `a08d6a0`. The Instagram Worker deployed as version `3d06ad3f-4eb3-44ec-b136-ea25cc16435e`; the public site Worker deployed as `7cacd339-1627-4d30-8eea-3e1c3fc01321`.

The owner-authorized reconnect in Arc returned “Connected @thbettinghub successfully.” The operator status reported `connected=true`, `target=thbettinghub`, `tokenExpired=false`, expiry February 4, 2027, and publishing enabled. The read-only provider check verified the same Business account. The private war room changed from “Token expired” to a non-expired Reel station, although its latest published Reel receipt remains from November 25; this is not proof of a new Reel. Live fetches of `/`, `/join`, `/free-pick`, `/membership`, and `/faq` all contained the new Instagram URL and none contained the old URL. No Reel was forced for the previous day's pick.
