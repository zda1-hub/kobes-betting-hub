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
