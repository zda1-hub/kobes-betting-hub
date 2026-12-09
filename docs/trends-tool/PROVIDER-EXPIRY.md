# NBA Trends provider expiry

The owner's BALLDONTLIE NBA ALL-STAR dashboard says access ends December 14,
2026. The Odds API dashboard says access ends December 27, 2026. The presence
of a saved API key does not prove that paid access is still available. The bot
stops NBA member searches and new NBA rank refreshes after December 14 in
America/Phoenix; it leaves NFL rank refreshes running. After December 27, the
member search that needs Odds API events is held. Existing rank sheets retain
their printed data dates and are not represented as fresh.

The free BALLDONTLIE tier exposes teams, players and games, but player game
stats and active players need ALL-STAR. Those fields are required to produce
real, DNP-aware L5/L10/L20 prop trends and today's eligible roster. NBA.com
statistics terms do not permit use in a gambling-linked commercial tool.
SportsDataverse's CC BY license covers its own rights and does not establish
rights to the upstream NBA data. Do not enable either as a substitute in the
paid VIP prop tool.

If access is renewed, verify the provider dashboard and a live player-game
stats request, then extend `BDL_NBA_API_KEY_ACCESS_THROUGH_PT` or
`ODDS_API_KEY_ACCESS_THROUGH_PT` in Render to the actual paid-through PT date.
An invalid date override fails closed. No member roles, prices, pick posting,
or stored historical stats are changed by this gate.

Sources: [BALLDONTLIE API docs](https://docs.balldontlie.io/),
[NBA.com terms](https://www.nba.com/termsofuse),
[SportsDataverse license note](https://github.com/sportsdataverse/sportsdataverse-data/blob/main/README.Rmd).
