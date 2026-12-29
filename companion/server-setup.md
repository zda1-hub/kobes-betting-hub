# Companion service

Use one long-running Node 24+ process with a private persistent volume. The custom HTTP server handles Discord and Socket.IO alongside Next.js. Static hosting and plain next start omit the session and sync layers.

## Configuration

1. Copy .env.example to .env.local. Keep it and the database out of source control. Set KBH_ORIGIN to the exact HTTPS origin without a trailing slash. Bind HOSTNAME_BIND to 0.0.0.0 behind the host's TLS proxy, and allow WebSocket upgrades at /socket.io/.
2. Register that origin plus /auth/callback in the [Discord application](https://discord.com/developers/applications). Configure a dedicated bot with Server Members and Message Content intents. Grant View Channel and Read Message History only for intended member feeds. Do not grant Administrator. Set the private board allowlist explicitly using Discord user IDs.
3. Confirm channel IDs and role IDs against the live guild. Chat needs an incoming webhook created in the specified chat channel. The server checks its destination on send. Leaving CHAT_WEBHOOK_URL blank makes the app read only. The bot respects Discord channel visibility, timeouts and member send permissions. Slowmode rooms are read only to avoid bypassing Discord restrictions.
4. Generate VAPID keys once, store them privately, and set the public key, private key and subject. Push contains the channel label only. Use a private, non-public path for KBH_DB. Mount the bot's review queue read only for the free daily trend. A Discord mirror alone does not include the shared trend snapshot.
5. From companion run npm ci, npm test, npm run build and npm start. The server creates the schema on startup. For local development use npm run dev. The board uses separate storage next to the companion database.

## Release checks

Verify the public preview is unchanged across repeated requests on the same Phoenix date. Check a free account cannot fetch VIP history by direct URL. Test role removal with a connected client. Confirm a sanctioned chat message has a Discord APP badge and never pings mentions. Confirm edits and deletions propagate. Verify a browser push on an installed device before muting Discord. Sign out and verify further requests are denied.

The app requests identify and guilds.members.read. Login tokens are discarded after the membership check. Session cookies expire after 24 hours. The private SQLite database holds session hashes, message snapshots for up to 30 days, and push subscriptions until logout, server departure, opt-out or subscription expiry. Refer to [Discord OAuth](https://docs.discord.com/developers/topics/oauth2) and [Discord webhooks](https://docs.discord.com/developers/resources/webhook).

## Support and private commands

1. Set KBH_OWNER_ID to exactly one verified Discord user ID. Until set, support is hidden and the private API denies access. Being a board reviewer, server admin or VIP alone never qualifies. Keep this ID stable. Handing ownership to someone else gives them the shared support inbox.
2. Keep a single persistent server with KBH_DB on private storage. Support messages, push acceptance status and commands are stored in SQLite until manually removed. Limit backups to authorized operators. Do not ask for card or login details.
3. Enable VAPID and have the owner sign in on the intended device and enable alerts via the bell. On iPhone open the installed home screen app. Verify a test message on the real device. Push acceptance does not ensure arrival. When unavailable, the in-app event and inbox still work.
4. The deadline is 15 seconds from server receipt. Multiple messages during that window share the first deadline. A new question after AI starts another window. Opening the inbox list does not claim a question. Opening a thread claims it before typing is enabled, even after fallback. Resolve to close it. Restart resumes overdue timers. Alerts carry no message text.
5. The local assistant classifies requests against a small vocabulary and uses reviewed responses. No external AI account or generative model is connected. Unsupported personal matters stay for human follow-up. Owner reports cover the last 24 hours of synced activity, latest five support questions and latest three ledger posts. These may be partial.
6. Owner examples include "draft announcement: today's writeup is up", "edit MESSAGE_ID: revised copy", "set chat topic to tonight's games", "turn free preview off" and "trial: https://kobesbettinghub.com/join". Review the exact action then confirm or cancel within ten minutes. Only this bot's own announcements can be edited. No mass mentions, arbitrary URLs, permission changes or deletions. Topic changes require Manage Channels on the selected channel. Free preview switch applies only to the companion. Check Discord before retrying any unverified or interrupted execution.
