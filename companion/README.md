# Kobe’s Betting Hub companion

1. Directory map. pages/index.js is the member feed. pages/board.js is reviewer-only. pages/api/board.js enforces owner access. board.cjs stores independent decisions and audit history. mirror.cjs reads the last 100 messages per approval channel. public contains the installed icons, manifest and notification worker. docs/growth.md contains drafts.
2. Copy .env.example into .env.local outside version control. Follow server-setup.md. Register the exact HTTPS origin plus /auth/callback. Only Kobe and Zakai belong in DISCORD_ADMIN_IDS. Use an isolated origin with no other hosted apps.
3. schema.sql sets up SQLite on first launch. Store the database and board.sqlite on the same persistent private volume with backups. Separate board state has no public data endpoint.
4. server.cjs starts the bot, socket transport and Next server. Use a dedicated app token. A second copy of the main bot must never run. Grant read access to only the configured rooms. A chat webhook grants writing to community chat alone. An optional server-side BOARD_TOKEN can read private drafts authored by BOARD_BOT_ID. On a shared host prefer a read-only EDITORIAL_DIR. The decision log does not dispatch to existing publishers. Never treat a saved decision as proof of delivery.
5. Run npm ci, npm test, npm run build and npm start on Node 24 or newer. Development uses npm run dev. Verify / and /board with a nonmember, a free member, VIP, and a reviewer. Sign in to Discord on the installed app. Keep Discord alerts active until a test browser notification arrives.

## Release checks

Use the existing private approvals in parallel. Check expired game holds, media and source versions. Only retire legacy queues after a full approved delivery and duplicate check. Untimed drafts display Unscheduled. Protect the app with HTTPS, monitor disk growth and back up before retiring anything. Verify each account’s role on revocation. No service worker cache stores private messages.
