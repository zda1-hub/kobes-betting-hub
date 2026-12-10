# Daily best-stats announcement draft

The existing daily general recap and writeup/exclusive recap approval flows are unchanged.

After 07:30 America/Phoenix each morning, Kobe Bot checks the seven completed Arizona dates ending yesterday. It reads the canonical pick log and saved individual-wager grading ledgers. It does not grade picks in this job or fetch new scores. A source qualifies for a highlight only when every distinct published wager in the period has a verified final result URL and timestamp, at least 10 win/loss decisions are settled, and its win rate is at least 70%. Identical reposts count once; losses stay in the record. Up to two qualifying source records appear with their exact sample sizes. The screenshot examples are never used as data.

The bot sends one separate copy-ready draft to the configured private `SOCIAL_POST_APPROVAL_CHANNEL_ID`. Kobe or Zakai may mark it approved or passed. Approval records only their review of the copy; it **does not** publish to any public channel or social account. The footer marker prevents a second draft for the same date on normal retries and restarts. If no source qualifies, the bot sends a private hold receipt without approval buttons, so no unverified headline is offered.

`DAILY_HIGHLIGHT_DRAFTS_ENABLED=false` disables this draft. `DAILY_HIGHLIGHT_DRAFT_AT=07:30` changes the Arizona start time. The social approval channel, guild ID, and pick log path are the same settings already used by the bot.
