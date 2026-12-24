# Daily best-stats announcement draft

The existing daily general recap and writeup/exclusive recap approval flows are unchanged.

After 07:30 America/Phoenix each morning, Kobe Bot checks the seven completed Arizona dates ending yesterday. It reads the canonical pick log and saved individual-wager grading ledgers. It does not grade picks in this job or fetch new scores. A source qualifies for a highlight only when every distinct published wager in the period has a verified final result URL and timestamp, at least 10 win/loss decisions are settled, and its win rate is at least 70%. Identical reposts count once; losses stay in the record. Up to two qualifying source records appear with their exact sample sizes. The screenshot examples are never used as data.

The bot sends one separate copy-ready draft to the configured private `SOCIAL_POST_APPROVAL_CHANNEL_ID`. Kobe or Zakai may mark it approved or passed. Approval records only their review of the copy; it **does not** publish to any public channel or social account. The footer marker prevents a second draft for the same date on normal retries and restarts. If no source qualifies, the bot sends a private hold receipt without approval buttons, so no unverified headline is offered.

`DAILY_HIGHLIGHT_DRAFTS_ENABLED=false` disables this draft. `DAILY_HIGHLIGHT_DRAFT_AT=07:30` changes the Arizona start time. The social approval channel, guild ID, and pick log path are the same settings already used by the bot.

## Separate expert recap channel

Set EXPERT_RECAP_CHANNEL_ID to the Discord text channel ID for recaps and include it in ALLOWED_CHANNEL_IDS. Leave it unset to disable. The channel must belong to DISCORD_GUILD_ID, include “recap” in its name and exclude “approval” and “review”. Kobe Bot needs View Channel, Read Message History, Send Messages and Embed Links. There is no fallback to the pick channel or announcements.

Once enabled, the bot sends a stats only recap automatically at the first five minute check from 7:30 AM Arizona time. It uses the last seven completed operating dates through yesterday, expert picks and configured writeup channels. Identical wagers count once per source per day. Writeups form one group. Only verified wins and losses enter percentages. Up to two experts above 55% with at least ten decisions and no unresolved wagers get separate lines. A losing week still runs. Empty logs retry. A dated bot footer in recent channel history prevents normal restart duplicates. No pings or promotion links. The separate private promotional draft and its 70% threshold remain unchanged.
