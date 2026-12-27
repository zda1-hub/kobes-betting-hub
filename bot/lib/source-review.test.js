const test = require('node:test');
const assert = require('node:assert/strict');
const {
  approvalCopySha256,
  assertApprovalCopyMatches,
  assertCompleteWriteup,
  assertFreePickEligible,
  assertPublishableExtraction,
  buildSourcePickApprovalEmbed,
  buildSourcePickEmbed,
  independentWriteupPacket,
  sourceCapperName,
  sourceEvidence,
  sourceTerms,
  writeupDescription
} = require('./source-review');
const { isolatePlayPacket } = require('./play-evidence');

const packet = {
  source: { handle: 'ExampleSource', media_urls: ['https://example.com/pick.png'],
    text: 'Jacob Misiorowski OVER 6.5 strikeouts -115\nTeam ML +120' },
  approval: { image_url: 'https://example.com/player-photo.png' },
  analysis: {
    status: 'SOURCE_EXTRACTED',
    extraction: {
      is_pick_candidate: true,
      source_capper_name: 'Example Capper',
      selection: 'Jacob Misiorowski OVER',
      player_name: 'Jacob Misiorowski',
      line: '6.5 strikeouts',
      odds_american: '-115',
      units: '1u',
      source_claims: [
        'Cleared 6+ strikeouts in 4 of the last 5 starts',
        'Opponent ranks bottom 10 in strikeout avoidance',
        'Strong recent road form',
        'Pitch count supports the over',
        'Matchup favors strikeouts'
      ],
      plays: [{
        selection: 'Jacob Misiorowski OVER',
        player_name: 'Jacob Misiorowski',
        line: '6.5 strikeouts',
        odds_american: '-115',
        units: '1u'
      }, {
        selection: 'Team ML',
        line: '',
        odds_american: '+120',
        units: ''
      }]
    }
  }
};

test('formats a writeup source in Kobe’s pick-first layout', () => {
  const embed = buildSourcePickEmbed(packet, 'FREE PICK');
  assert.equal(embed.description, 'Jacob Misiorowski OVER 6.5 strikeouts (-115)\nTeam ML (+120)\n\n- Cleared 6+ strikeouts in 4 of the last 5 starts\n- Opponent ranks bottom 10 in strikeout avoidance\n- Strong recent road form\n- Pitch count supports the over\n- Matchup favors strikeouts');
  assert.equal(embed.image.url, 'https://example.com/player-photo.png');
});

test('does not turn Cody’s season-long hit list into expert picks', () => {
  const historical = structuredClone(packet);
  historical.source = { handle: 'CodyBrownBets', publish_mode: 'monitored_terms',
    text: 'There are 52 NFL props that have cashed in every single game this season.\nAaron Rodgers 175+ Passing Yards' };
  historical.analysis.extraction.plays = [{ selection: 'Aaron Rodgers 175+ Passing Yards',
    player_name: 'Aaron Rodgers', market: 'passing yards', odds_american: '' }];
  assert.throws(() => assertPublishableExtraction(historical), /historical prop list/);
});

test('places a verified player team directly under the player name without guessing from the matchup', () => {
  const teamPacket = structuredClone(packet);
  teamPacket.analysis.extraction.plays = [{
    selection: 'Jacob Misiorowski OVER 6.5 strikeouts',
    player_name: 'Jacob Misiorowski',
    verified_team_name: 'Milwaukee Brewers',
    line: '6.5 strikeouts',
    odds_american: '-115',
    units: '1u'
  }];
  const description = buildSourcePickEmbed(teamPacket, 'FREE PICK').description;
  assert.match(description, /^\*\*Jacob Misiorowski\*\*\n\*Milwaukee Brewers\*\nOVER 6\.5 strikeouts \(-115\)/);

  delete teamPacket.analysis.extraction.plays[0].verified_team_name;
  assert.match(buildSourcePickEmbed(teamPacket, 'FREE PICK').description, /^Jacob Misiorowski OVER 6\.5 strikeouts \(-115\)/);
});

test('keeps the approval card exactly identical to the member post with no source URL', () => {
  const approval = buildSourcePickApprovalEmbed({ ...packet, source: { ...packet.source, post_url: 'https://x.com/ExampleSource/status/123' } }, 'FREE PICK');
  const memberPost = buildSourcePickEmbed(packet, 'FREE PICK');
  assert.deepEqual(approval, memberPost);
  assert.equal(memberPost.description.includes('original X post'), false);
});

test('preserves MySpariEdge model, fair, book and edge values on only that play', () => {
  const source = structuredClone(packet);
  source.source = { handle: 'MySpariEdge', publish_mode: 'monitored_terms' };
  source.analysis.extraction.source_capper_name = 'MySpariEdge Model';
  source.analysis.extraction.plays = [
    { selection: 'Jaxon Smith-Njigba Anytime TD', player_name: 'Jaxon Smith-Njigba', odds_american: '-175',
      source_claims: ['Model 54.2%', 'Fair -118', 'Book -175 FanDuel', 'Edge 3.2%'] },
    { selection: 'CeeDee Lamb Anytime TD', player_name: 'CeeDee Lamb', odds_american: '+115',
      source_claims: ['Model 47.3%', 'Fair +111', 'Book +115 circasports'] }
  ];
  const first = isolatePlayPacket(source, source.analysis.extraction.plays[0]);
  const approval = buildSourcePickApprovalEmbed(first, 'PAID PICK');
  assert.deepEqual(approval, buildSourcePickEmbed(first, 'PAID PICK'));
  assert.match(approval.description, /Jaxon Smith-Njigba Anytime TD -175/);
  assert.match(approval.description, /source model probability: 54\.2%/);
  assert.match(approval.description, /source fair odds: -118/);
  assert.match(approval.description, /source book price: -175/);
  assert.match(approval.description, /source-reported edge: 3\.2%/);
  assert.doesNotMatch(approval.description, /47\.3%|\+111|\+115/);
});

test('preserves PropFarmHQ hit-rate sample and source-posted price without inventing an external quote', () => {
  const source = structuredClone(packet);
  source.source = { handle: 'PropFarmHQ', publish_mode: 'monitored_terms' };
  source.analysis.extraction.source_capper_name = 'PropFarmHQ';
  source.analysis.extraction.plays = [{ selection: 'Hunter Henry Over 28.5 Receiving Yards',
    player_name: 'Hunter Henry', odds_american: '', source_claims: ['70% last 10 games', '11/13 home games'] }];
  const description = buildSourcePickEmbed(source, 'PAID PICK').description;
  assert.match(description, /source hit rate: 70% last 10 games/);
  assert.match(description, /source hit rate: 11\/13 home games/);
  assert.doesNotMatch(description, /2\.01|\+10[0-9]|-1[0-9][0-9]/);
});

test('holds a fair-only price rather than presenting it as a bookmaker quote', () => {
  const source = structuredClone(packet);
  source.source = { handle: 'MySpariEdge', publish_mode: 'monitored_terms' };
  source.analysis.extraction.source_capper_name = 'MySpariEdge Model';
  source.analysis.extraction.plays = [{ selection: 'Jaxon Smith-Njigba Anytime TD',
    player_name: 'Jaxon Smith-Njigba', odds_american: '-118', source_claims: ['Fair -118', 'Model 54.2%'] }];
  assert.throws(() => buildSourcePickApprovalEmbed(source, 'PAID PICK'), /fair odds but no bookmaker quote/);
  source.analysis.extraction.plays[0].source_claims.push('Book -175 FanDuel');
  assert.throws(() => buildSourcePickApprovalEmbed(source, 'PAID PICK'), /conflicts with the source bookmaker quote/);
});

test('other source cards retain the same text without metric lines', () => {
  const other = structuredClone(packet);
  other.source = { handle: 'ExampleSource', publish_mode: 'monitored_terms' };
  other.analysis.extraction.source_capper_name = 'Example Capper';
  other.analysis.extraction.plays = [{ selection: 'Hunter Henry Over 28.5 Receiving Yards',
    player_name: 'Hunter Henry', odds_american: '-110', source_claims: ['70% last 10 games'] }];
  assert.equal(buildSourcePickEmbed(other, 'PAID PICK').description,
    '@ExampleSource\n• Hunter Henry Over 28.5 Receiving Yards -110');
});

test('removes duplicated prop text, timestamps, and promotional source claims', () => {
  const embed = buildSourcePickEmbed({
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: 'Jacob Misiorowski over 17.5 outs', player_name: 'Jacob Misiorowski', line: '17.5', odds_american: '+100', units: '' }],
        source_claims: [
          'MLB Pick of the Day',
          '(7:40PM) Jacob Misiorowski over 17.5 outs +100',
          'Over in 5 straight',
          'Went 18 outs in both games vs. CHC',
          "Let's catch some Ws today"
        ]
      }
    }
  }, 'FREE PICK');
  assert.equal(embed.description, 'Jacob Misiorowski over 17.5 outs (+100)\n\n- Over in 5 straight\n- Went 18 outs in both games vs. CHC');
});

test('cleans the exact Bijan production duplication and dangling-link fragment', () => {
  const embed = buildSourcePickEmbed({
    ...packet,
    approval: { image_url: null },
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        event: 'ATL @ PIT',
        market: 'Receiving Yards',
        plays: [{
          selection: 'Bijan Robinson o29.5 Receiving YDs',
          player_name: 'Bijan Robinson',
          line: '29.5 Receiving Yards',
          odds_american: '-140',
          units: '',
          event: 'ATL @ PIT'
        }],
        source_claims: [
          'Bijan Robinson o 29.5 Receiving Yards (-140 DK)',
          'Bijan averaged 48.2 receiving yards per game last season, finishing with 103 targets, 79 catches and 820 yards.',
          'He cleared 29.5 in 12 of 17 games (71%), including 82 yards at https://t.co/example',
          'Avg: 40.7',
          'Median: 38',
          '7 of 10 games 70%'
        ]
      }
    }
  }, 'FREE PICK');
  assert.equal(embed.description, 'Bijan Robinson o29.5 Receiving YDs (-140)\n\n- Bijan averaged 48.2 receiving yards per game last season, finishing with 103 targets, 79 catches and 820 yards\n- He cleared 29.5 in 12 of 17 games (71%)\n- Avg: 40.7\n- Median: 38\n- 7 of 10 games 70%');
});

test('keeps writeup cards to the prop followed by clean relevant bullets', () => {
  const embed = buildSourcePickEmbed({
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: 'Cooper Kupp Over 2.5 Receptions', player_name: 'Cooper Kupp', line: '2.5 receptions', odds_american: '-132', units: '' }],
        source_claims: [
          '• Kupp has cleared 2+ receptions in 9 of his last 10 games (ESPN)',
          'Opponent allowed 7 receptions to the opposing slot receiver — NFL.com',
          'Source: ESPN',
          'https://example.com/research'
        ]
      }
    }
  }, 'FREE PICK');
  assert.equal(embed.description, 'Cooper Kupp Over 2.5 Receptions (-132)\n\n- Kupp has cleared 2+ receptions in 9 of his last 10 games\n- Opponent allowed 7 receptions to the opposing slot receiver');
});

test('does not include promotional banger wording in a writeup', () => {
  const embed = buildSourcePickEmbed({
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: 'Cooper Kupp Over 2.5 Receptions', player_name: 'Cooper Kupp', line: '2.5 receptions', odds_american: '-132', units: '' }],
        source_claims: ['NFL 2 banger', 'Kupp has cleared 2+ receptions in 9 of his last 10 games']
      }
    }
  }, 'FREE PICK');
  assert.equal(embed.description, 'Cooper Kupp Over 2.5 Receptions (-132)\n\n- Kupp has cleared 2+ receptions in 9 of his last 10 games');
});

test('removes social engagement bait while preserving the play breakdown', () => {
  const embed = buildSourcePickEmbed({
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: 'Kenneth Walker III over 17.5 receiving yards', player_name: 'Kenneth Walker III', line: '17.5 receiving yards', odds_american: '-112', units: '' }],
        source_claims: [
          '150 ❤️s if you want some parlays',
          'He is the bellcow as long as he is healthy',
          'Edge vs Line +10.85',
          'avg 26.35 · line 15.5',
          'He cleared this mark in 11 of 17 games'
        ]
      }
    }
  }, 'PAID PICK');
  assert.equal(embed.description, 'Kenneth Walker III over 17.5 receiving yards (-112)\n\n- He is the bellcow as long as he is healthy\n- Edge vs Line +10.85\n- avg 26.35 · line 15.5\n- He cleared this mark in 11 of 17 games');
});

test('does not count generic season hype as writeup evidence', () => {
  const malformed = {
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: 'George Pickens over 59.5 receiving yards', player_name: 'George Pickens', line: '59.5', odds_american: '-150', units: '' }],
        source_claims: ['NFL IS BACK', 'Football is back'],
        supporting_notes: [
          { text: 'George Pickens averaged 84.1 receiving yards per game in the 2025 regular season' }
        ]
      }
    }
  };
  assert.deepEqual(sourceEvidence(malformed), [
    'George Pickens averaged 84.1 receiving yards per game in the 2025 regular season'
  ]);
});

test('preserves decimal averages while still removing numbered bullet markers', () => {
  const averages = structuredClone(packet);
  averages.analysis.extraction.plays = undefined;
  averages.analysis.extraction.selection = 'Amen Thompson Over 15.5 Points';
  averages.analysis.extraction.line = '15.5';
  averages.analysis.extraction.source_claims = [
    '16.4 PPG season average',
    '18.7 PPG in favorable restricted-area matchups',
    '1. Opponent allows points in the paint'
  ];
  assert.deepEqual(sourceEvidence(averages), [
    '16.4 PPG season average',
    '18.7 PPG in favorable restricted-area matchups',
    'Opponent allows points in the paint'
  ]);
});

test('does not count promotional copy as regular writeup breakdowns', () => {
  const malformed = {
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: 'Garrett Mitchell over 7.5 hitter fantasy score', player_name: 'Garrett Mitchell', line: '7.5', odds_american: '', units: '' }],
        source_claims: [
          'Make 620X your money',
          '100$ to one person when this hits',
          'If I like the demons',
          'You gonna love regular',
          '$1 to win $620',
          '6-Pick Power Play',
          'Slide for Refund: $1'
        ]
      }
    }
  };
  assert.deepEqual(sourceEvidence(malformed), []);
});

test('does not use other selections as breakdown bullets', () => {
  const malformed = {
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: 'Corbin Carroll TO HIT A HOME RUN', player_name: 'Corbin Carroll', line: '', odds_american: '+470', units: '' }],
        source_claims: [
          'Pete Alonso TO Hit a Home Run',
          'Corbin Carroll TO Hit a Home Run',
          'Cal Raleigh TO Hit a Home Run',
          '+7728'
        ]
      }
    }
  };
  assert.deepEqual(sourceEvidence(malformed), []);
});

test('rejects unrelated timeline chatter even when it appears beside a real pick', () => {
  const malformed = {
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: 'Joey Loperfido - Houston Astros 3-run home run', player_name: 'Joey Loperfido', line: '', odds_american: '+950', units: '' }],
        source_claims: [
          'I just scrolled the entire @mlbhr timeline tonight and found five total parlays that hit',
          'We are officially in the MLB scamball era',
          'It is going to be amazing watching lawsuits against sportsbooks',
          'Pencil pushers, executives, and players are all headed to prison',
          'There is strong evidence that MLB changed the baseballs',
          'Almost every contact-quality Statcast metric has seen an outlier uptick',
          'I am just done with gambling'
        ]
      }
    }
  };
  assert.deepEqual(sourceEvidence(malformed), []);
});

test('rejects copied board headings and other selections from a pick breakdown', () => {
  const malformed = {
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: 'Michigan State -13.5', player_name: '', line: '-13.5', odds_american: '-178', units: '' }],
        source_claims: ['Spread: Iowa State +14', 'Total: Over 47.5', 'Player Props: PASS', '+12% edge']
      }
    }
  };
  assert.deepEqual(sourceEvidence(malformed), []);
});

test('rejects percentage EV board cells as writeup evidence', () => {
  const malformed = {
    ...packet,
    analysis: { ...packet.analysis, extraction: { ...packet.analysis.extraction,
      plays: [{ selection: 'Tyler Bass Kicking Points Over 7.5', player_name: 'Tyler Bass', line: '7.5', odds_american: '', units: '' }],
      source_claims: ['3% EV', '0% EV', '9% EV', '2% EV']
    } }
  };
  assert.deepEqual(sourceEvidence(malformed), []);
});

test('keeps relevant LeBron-style bullets and removes an unrelated player bullet', () => {
  const writeup = {
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: 'LeBron James over 22.5 points', player_name: 'LeBron James', line: '22.5 points', odds_american: '', units: '' }],
        event: 'Philadelphia 76ers @ New York Knicks',
        source_claims: [
          'Has over 20 points in 6 straight',
          'Has over 28 points against the Knicks in 6 of 8 matchups',
          'Knicks missing Towns so James should see better interior looks',
          'Embiid is hurt and James has scored over 25 in all games without Embiid',
          'Christian Gonzalez put JSN in a body bag'
        ]
      }
    }
  };
  assert.deepEqual(sourceEvidence(writeup), [
    'Has over 20 points in 6 straight',
    'Has over 28 points against the Knicks in 6 of 8 matchups',
    'Knicks missing Towns so James should see better interior looks',
    'Embiid is hurt and James has scored over 25 in all games without Embiid'
  ]);
});

test('keeps factual support while removing research-source labels and raw stat aliases', () => {
  const embed = buildSourcePickEmbed({
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: 'SMU/Florida State over 53.5 points', player_name: '', line: '53.5', odds_american: '-118', units: '' }],
        source_claims: [],
        supporting_notes: [
          { text: 'SMU averaged 32.23 points per game (Points Per Game PPG = 32.23) in the 2025 season (team cumulative statistics)' },
          { text: 'Florida State averaged 33.00 points per game (Points Per Game = 33.00) in the 2025 season (team cumulative statistics)' },
          { text: 'The matchup is scheduled for Sep. 7, 2026 at Florida State in Tallahassee (SMU’s 2026 schedule lists “at Florida State — Sep 7, Tallahassee, Fla.”)' }
        ]
      }
    }
  }, 'FREE PICK');
  assert.equal(embed.description, 'SMU/Florida State over 53.5 points (-118)\n\n- SMU averaged 32.23 points per game in the 2025 season\n- Florida State averaged 33.00 points per game in the 2025 season\n- The matchup is scheduled for Sep. 7, 2026 at Florida State in Tallahassee');
});

test('formats leaked-capper picks as terms only, without the source image', () => {
  const embed = buildSourcePickEmbed({
    ...packet,
    source: { ...packet.source, publish_mode: 'terms_only' }
  }, 'PAID PICK');
  assert.equal(embed.description, 'Example Capper\n• Jacob Misiorowski OVER 6.5 strikeouts -115 (1u)\n• Team ML +120');
  assert.equal(embed.image, undefined);
});

test('shows the monitored X author above the wager without copying evidence or media', () => {
  const monitored = require('./source-review').monitoredTermsPacket(packet);
  const embed = buildSourcePickEmbed(monitored, 'PAID PICK');
  assert.equal(embed.description, '@ExampleSource\n• Jacob Misiorowski OVER 6.5 strikeouts -115 (1u)\n• Team ML +120');
  assert.equal(embed.image, undefined);
  assert.throws(() => assertFreePickEligible(monitored), /Kobe’s original writeup/);
});

test('monitored X approval and paid post keep the exact posting capper handle', () => {
  const monitored = require('./source-review').monitoredTermsPacket({
    ...packet,
    source: { handle: 'PeakyProps', display_name: 'Peaky Props' },
    analysis: { status: 'SOURCE_EXTRACTED', extraction: {
      is_pick_candidate: true, source_capper_name: '',
      plays: [{ selection: "D'Andre Swift o14.5 Rush Attempts (-110)", player_name: "D'Andre Swift",
        line: '14.5 Rush Attempts', odds_american: '-110', units: '' }]
    } }
  });
  const approval = buildSourcePickApprovalEmbed(monitored, 'APPROVED PICK');
  const memberPost = buildSourcePickEmbed(monitored, 'PAID PICK');
  assert.equal(approval.description, "@PeakyProps\n• D'Andre Swift o14.5 Rush Attempts (-110)");
  assert.equal(memberPost.description, approval.description);
  assert.throws(() => assertPublishableExtraction({ ...monitored, source: { publish_mode: 'monitored_terms' } }), /original capper/i);
});

test('formats an exclusive approval card as capper, bet, and stated stake only', () => {
  const embed = buildSourcePickEmbed({
    ...packet,
    source: { ...packet.source, publish_mode: 'terms_only' },
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        source_capper_name: '@CAPPERSCASH',
        plays: [{ selection: 'New York Yankees ML -107', player_name: '', line: '-107', odds_american: '-107', units: '80k' }]
      }
    }
  }, 'PAID PICK');
  assert.equal(embed.description, '@CAPPERSCASH\n• New York Yankees ML -107 (80k)');
});

test('uses destination names directly on approval buttons', () => {
  const buttons = require('./source-review').reviewButtons('20260907-001-X', {
    freeLabel: 'Post to #daily-free-play',
    paidLabel: 'Post to #mlb-writeups'
  });
  assert.equal(buttons[0].components[0].label, 'Post to #daily-free-play');
  assert.equal(buttons[0].components[1].label, 'Post to #mlb-writeups');
  assert.equal(buttons[0].components[2].label, 'Edit details');

  const monitoringOnly = require('./source-review').reviewButtons('20260907-002-X', {
    freeDisabled: true,
    freeLabel: 'Free needs Kobe writeup',
    paidLabel: 'Post terms to #nfl-writeups'
  });
  assert.equal(monitoringOnly[0].components[0].disabled, true);
  assert.equal(monitoringOnly[0].components[1].disabled, false);

  const expertOnly = require('./source-review').reviewButtons('20260907-003-X', {
    paidOnly: true,
    paidLabel: 'Post to #expert-picks'
  });
  assert.deepEqual(expertOnly[0].components.map((button) => button.label), ['Post to #expert-picks', 'Reject']);

  const normalized = require('./source-review').expertOnlyButtonsFromMessage(monitoringOnly);
  assert.deepEqual(normalized[0].components.map((button) => button.label), ['Post terms to #nfl-writeups', 'Prepare as Free Pick', 'Reject']);
  assert.equal(normalized[0].components[0].disabled, false);
});

test('explains why research-gated approval buttons are locked', () => {
  const { researchHoldLabel } = require('./source-review');
  assert.equal(researchHoldLabel('STARTED_OR_FINISHED.'), 'Game already started · posting locked');
  assert.equal(researchHoldLabel('ESPN could not resolve the player on the matched event roster.'), 'Player not verified on game roster');
  assert.equal(researchHoldLabel('ESPN could not supply enough relevant facts for the locked writeup format.'), 'Not enough verified ESPN research');
});

test('does not treat a leaked-source account as the original capper', () => {
  const leakedPacket = {
    ...packet,
    source: { ...packet.source, publish_mode: 'terms_only', display_name: 'Cappers Cash', handle: 'CappersCash_' },
    analysis: {
      ...packet.analysis,
      extraction: { ...packet.analysis.extraction, source_capper_name: '' }
    }
  };
  assert.equal(sourceCapperName(leakedPacket), '');
  assert.throws(() => assertPublishableExtraction(leakedPacket), /original capper/);

  const echoedSource = {
    ...leakedPacket,
    analysis: {
      ...leakedPacket.analysis,
      extraction: { ...leakedPacket.analysis.extraction, source_capper_name: 'Cappers Cash' }
    }
  };
  assert.equal(sourceCapperName(echoedSource), '');
});

test('credits the named original capper when Cody supplies an exclusive', () => {
  const supplier = {
    ...packet,
    source: { ...packet.source, handle: 'CodyBrownBets', display_name: 'Cody Brown Bets',
      original_capper_required: true, publish_mode: 'monitored_terms' },
    analysis: { ...packet.analysis, extraction: { ...packet.analysis.extraction,
      source_capper_name: 'Original Capper' } }
  };
  assert.equal(sourceCapperName(supplier), 'Original Capper');
  const approval = buildSourcePickApprovalEmbed(supplier, 'APPROVED PICK');
  assert.match(approval.description, /^Original Capper\n/);
  assert.doesNotMatch(approval.description, /CodyBrownBets/);
  assert.equal(sourceCapperName({ ...supplier, analysis: { ...supplier.analysis, extraction: {
    ...supplier.analysis.extraction, source_capper_name: '@CodyBrownBets' } } }), '');
  assert.equal(sourceCapperName({ ...supplier, source: { ...supplier.source, original_capper_required: undefined },
    analysis: { ...supplier.analysis, extraction: { ...supplier.analysis.extraction,
      source_capper_name: '@CodyBrownBets' } } }), '');
  assert.equal(sourceCapperName({ ...supplier, analysis: { ...supplier.analysis, extraction: {
    ...supplier.analysis.extraction, source_capper_name: '' } } }), '');
  assert.throws(() => assertPublishableExtraction({ ...supplier, analysis: { ...supplier.analysis, extraction: {
    ...supplier.analysis.extraction, source_capper_name: '' } } }), /original capper/);
});

test('does not allow unclear capper or non-pick extraction to publish', () => {
  const noCapper = { ...packet, source: {}, analysis: { ...packet.analysis, extraction: { ...packet.analysis.extraction, source_capper_name: '' } } };
  assert.throws(() => assertPublishableExtraction(noCapper), /original capper/);
  assert.throws(() => assertPublishableExtraction({ ...packet, analysis: { ...packet.analysis, extraction: { ...packet.analysis.extraction, is_pick_candidate: false } } }), /not a verified pick candidate/);
  assert.deepEqual(sourceTerms(packet), ['Jacob Misiorowski OVER 6.5 strikeouts -115 (1u)', 'Team ML +120']);
});

test('holds expert approval cards when extraction found prices without wagers', () => {
  const oddsOnly = {
    ...packet,
    source: { handle: 'DanGambleAI', publish_mode: 'terms_only' },
    analysis: { status: 'SOURCE_EXTRACTED', extraction: {
      is_pick_candidate: true,
      source_capper_name: 'Dan Gamble',
      plays: ['-115', '-108', '-110'].map((odds_american) => ({
        selection: '', line: '', odds_american, units: ''
      }))
    } }
  };
  assert.throws(() => assertPublishableExtraction(oddsOnly), /price without the selection/);
  assert.throws(() => buildSourcePickApprovalEmbed(oddsOnly, 'APPROVED PICK'), /price without the selection/);
  assert.throws(() => assertFreePickEligible({ ...oddsOnly, source: {} }), /actual selection/);
  const mixed = structuredClone(oddsOnly);
  mixed.analysis.extraction.plays.unshift({ selection: 'Celtics ML', odds_american: '-120' });
  assert.throws(() => assertPublishableExtraction(mixed), /price without the selection/);
});

test('holds terms-only totals that omit the game or player from the member-facing selection', () => {
  const exclusive = {
    ...packet,
    source: { handle: 'ExclusiveSource', publish_mode: 'terms_only' },
    analysis: { status: 'SOURCE_EXTRACTED', extraction: {
      is_pick_candidate: true, source_capper_name: 'PorterPicks',
      plays: [{ selection: 'Over 66.5', event: 'Celtics at Knicks', odds_american: '-110', units: '4 units', market: 'total' }]
    } }
  };
  assert.throws(() => buildSourcePickApprovalEmbed(exclusive, 'APPROVED PICK'), /does not identify the game/);
  const priceAndStakeInline = structuredClone(exclusive);
  priceAndStakeInline.analysis.extraction.plays[0].selection = 'Over 66.5 -110 (4 units)';
  assert.throws(() => buildSourcePickApprovalEmbed(priceAndStakeInline, 'APPROVED PICK'), /does not identify the game/);
  const complete = structuredClone(exclusive);
  complete.analysis.extraction.plays[0].selection = 'Celtics at Knicks over 224.5';
  assert.doesNotThrow(() => buildSourcePickApprovalEmbed(complete, 'APPROVED PICK'));
});

test('allows verified Free Picks from any explicit betting market', () => {
  assert.doesNotThrow(() => assertFreePickEligible(packet));
  assert.throws(() => assertFreePickEligible({ ...packet, source: { ...packet.source, publish_mode: 'terms_only' } }), /original writeup/);
  assert.doesNotThrow(() => assertFreePickEligible({
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: { ...packet.analysis.extraction, plays: [packet.analysis.extraction.plays[0]] }
    }
  }));
  for (const selection of ['Bills -3.5', 'Bills ML -130', 'Bills vs Dolphins OVER 43.5']) {
    assert.doesNotThrow(() => assertFreePickEligible({
      ...packet,
      analysis: { ...packet.analysis, extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection, player_name: '', event: 'Bills vs Dolphins', line: '', odds_american: '', units: '' }]
      } }
    }));
  }
  assert.throws(() => assertFreePickEligible({
    ...packet,
    analysis: { ...packet.analysis, extraction: { ...packet.analysis.extraction,
      plays: [{ selection: 'Bills to win', player_name: '', event: 'Bills vs Dolphins' }] } }
  }), /clear betting market/);
});

test('recognizes NFL player-prop shorthand and does not require units', () => {
  for (const [terms, player_name] of [
    ['Drake Maye Over 25.5 Rushing Yds', 'Drake Maye'],
    ['Cooper Kupp Over 29.5 Receiving Yds', 'Cooper Kupp']
  ]) {
    assert.doesNotThrow(() => assertFreePickEligible({
      ...packet,
      analysis: {
        ...packet.analysis,
        extraction: {
          ...packet.analysis.extraction,
          plays: [{ selection: terms, player_name, line: '', odds_american: '', units: '' }]
        }
      }
    }));
  }
});

test('keeps a regular approval card usable when units and odds are absent', () => {
  const approval = buildSourcePickApprovalEmbed({
    ...packet,
    source: { ...packet.source, post_url: 'https://x.com/ExampleSource/status/456' },
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: 'Patriots-Seahawks UNDER', line: '44.5', odds_american: '', units: '' }],
        source_claims: []
      }
    }
  }, 'NFL PICK');
  assert.equal(approval.description, 'Patriots-Seahawks UNDER 44.5');
});

test('does not approve a player prop when the player name is absent', () => {
  const unnamedPlayerProp = {
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: "Over 5.5 K's", player_name: '', line: '5.5 K', odds_american: '-115', units: '' }]
      }
    }
  };
  assert.throws(() => assertFreePickEligible(unnamedPlayerProp), /player’s full name/);
  assert.throws(() => buildSourcePickEmbed(unnamedPlayerProp, 'PAID PICK'), /player’s full name/);
});

test('keeps an explicitly visible player name when extraction stored it in the event', () => {
  const eventNamed = {
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{
          selection: 'UNDER 1.5 Total Bases',
          player_name: '',
          line: 'UNDER 1.5',
          odds_american: '',
          units: '',
          event: 'Jose Ramirez — Cleveland Guardians (CLE)'
        }],
        source_claims: [
          'Jose Ramirez UNDER 1.5 Total Bases — 10/10 Games',
          'Cleveland has limited opposing production recently',
          'The matchup is scheduled today'
        ]
      }
    }
  };
  assert.equal(buildSourcePickEmbed(eventNamed, 'PAID PICK').description.split('\n')[0], 'Jose Ramirez UNDER 1.5 Total Bases');
});

test('recovers a player name only from a matching visible source claim', () => {
  const claimNamed = {
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{
          selection: 'Over 2.5 Earned Runs',
          player_name: '',
          line: '2.5',
          odds_american: '-124',
          units: '',
          event: 'CIN @ MIL'
        }],
        source_claims: [
          'Brady Singer O 2.5 ER (-124)',
          'Over this line in 8 of his last 10 starts',
          'The matchup is scheduled today'
        ]
      }
    }
  };
  assert.equal(buildSourcePickEmbed(claimNamed, 'PAID PICK').description.split('\n')[0], 'Brady Singer Over 2.5 Earned Runs (-124)');
});

test('does not turn a team side into a fake player name from a source phrase', () => {
  const teamSide = {
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{
          selection: 'Iowa -14',
          player_name: '',
          line: '-14',
          odds_american: '',
          units: '',
          event: 'Iowa State at Iowa'
        }],
        source_claims: ['SPREAD IOWA -14', 'The game is scheduled today', 'Iowa is favored']
      }
    }
  };
  assert.equal(buildSourcePickEmbed(teamSide, 'PAID PICK').description.split('\n')[0], 'Iowa -14');
});

test('holds an unnamed bare prop and a non-pick pass marker', () => {
  const bareProp = {
    ...packet,
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        plays: [{ selection: 'Over', player_name: '', line: '3.5', odds_american: '', units: '', event: 'LAD @ MIA' }],
        market: '',
        source_claims: ['The matchup is scheduled today', 'A valid trend is visible', 'The line is playable']
      }
    }
  };
  assert.throws(() => buildSourcePickEmbed(bareProp, 'PAID PICK'), /player’s full name/);

  const pass = {
    ...bareProp,
    analysis: {
      ...bareProp.analysis,
      extraction: { ...bareProp.analysis.extraction, plays: [{ selection: 'Player Props: PASS', line: '', odds_american: '', units: '', event: 'LAD @ MIA' }] }
    }
  };
  assert.throws(() => buildSourcePickEmbed(pass, 'PAID PICK'), /definitive play/);
});

test('holds stat tables and generic totals that do not show a real market or matchup', () => {
  const statTable = {
    ...packet,
    analysis: { ...packet.analysis, extraction: { ...packet.analysis.extraction, plays: [{ selection: 'Tyler Stephenson PA 5, H 3, BA .600', player_name: 'Tyler Stephenson', line: '', odds_american: '', units: '' }] } }
  };
  assert.throws(() => buildSourcePickEmbed(statTable, 'PAID PICK'), /explicit betting market/);

  const genericTotal = {
    ...packet,
    analysis: { ...packet.analysis, extraction: { ...packet.analysis.extraction, plays: [{ selection: 'OVER 8.5', player_name: '', line: '', odds_american: '', units: '', event: '' }] } }
  };
  assert.throws(() => buildSourcePickEmbed(genericTotal, 'PAID PICK'), /(player’s full name|must show the matchup)/);
});

test('formats a reversed player prop with the player first', () => {
  const reversed = {
    ...packet,
    analysis: { ...packet.analysis, extraction: { ...packet.analysis.extraction, plays: [{ selection: 'Over 17.5 Bryan Woo Outs', player_name: 'Bryan Woo', line: '17.5', odds_american: '-171', units: '' }] } }
  };
  assert.equal(buildSourcePickEmbed(reversed, 'PAID PICK').description.split('\n')[0], 'Bryan Woo Over 17.5 Outs (-171)');
});

test('does not duplicate structured odds already present in the selection', () => {
  const withOdds = {
    ...packet,
    analysis: { ...packet.analysis, extraction: { ...packet.analysis.extraction, selection: 'George Pickens over 59.5 receiving yards -115', player_name: 'George Pickens', line: '59.5', odds_american: '-115', plays: [] } }
  };
  assert.equal(buildSourcePickEmbed(withOdds, 'PAID PICK').description.split('\n')[0], 'George Pickens over 59.5 receiving yards -115');
});

test('locks a four-to-eight point writeup and detects approval drift', () => {
  const researched = independentWriteupPacket({
    ...packet,
    approval: {},
    analysis: {
      ...packet.analysis,
      extraction: {
        ...packet.analysis.extraction,
        source_claims: packet.analysis.extraction.source_claims.slice(0, 4)
      }
    }
  });
  assert.doesNotThrow(() => assertCompleteWriteup(researched));
  const copy = writeupDescription(researched);
  researched.approval.exact_final_copy = copy;
  researched.approval.exact_final_copy_sha256 = approvalCopySha256(copy);
  assert.equal(assertApprovalCopyMatches(researched), copy);
  researched.analysis.extraction.source_claims[0] = 'Changed after approval';
  assert.throws(() => assertApprovalCopyMatches(researched), /changed after approval/);
});

test('an owner detail edit changes evidence copy without changing wager terms', () => {
  const researched = independentWriteupPacket({
    ...packet,
    approval: { edited_evidence: [
      'He averaged 8 targets across the last four games',
      'The opponent allowed 7 catches to this position last week',
      'He played 80 percent of offensive snaps in Week 1',
      'His recent receiving production supports this matchup'
    ] }
  });
  const before = buildSourcePickEmbed(packet, 'PAID PICK').description.split('\n')[0];
  const after = writeupDescription(researched);
  assert.equal(after.split('\n')[0], before);
  assert.match(after, /averaged 8 targets/);
  assert.doesNotThrow(() => assertCompleteWriteup(researched));
});

test('holds a thin writeup instead of padding or publishing it', () => {
  const thin = independentWriteupPacket({
    ...packet,
    analysis: { ...packet.analysis, extraction: { ...packet.analysis.extraction, source_claims: ['One verified fact'] } }
  });
  assert.throws(() => assertCompleteWriteup(thin), /4–8 verified/);
});
