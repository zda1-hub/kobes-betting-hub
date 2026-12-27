const { genericCapperHeading } = require('../../pipeline/exclusive-text');
const { ButtonStyle, ComponentType } = require('discord.js');
const crypto = require('node:crypto');
const { isLegacySplit, legacyClaimAllowed } = require('./play-evidence');
const { isRetrospectivePropsList } = require('./source-intent');
const { supported: preservesSourceMetrics, sourceMetricLines, ambiguousFairPrice, contradictoryBookPrice } = require('./source-reported-metrics');

const MIN_WRITEUP_EVIDENCE = 4;
const MAX_WRITEUP_EVIDENCE = 8;

function visible(value, fallback = 'Not shown') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function visiblePlays(packet) {
  const extraction = packet.analysis?.extraction || {};
  const plays = Array.isArray(extraction.plays) && extraction.plays.length
    ? extraction.plays
    : [{
      selection: extraction.selection,
      player_name: extraction.player_name,
      line: extraction.line,
      odds_american: extraction.odds_american,
      units: extraction.units,
      event: extraction.event
    }];
  return plays
    .map((play) => ({
      // Source graphics often include the price in both the selection text
      // and the structured odds field. Keep the exact visible terms, but do
      // not make Kobe review a noisy duplicated price such as "-107 -107".
      selection: visible(play.selection, ''),
      playerName: playerNameFromPlay({
        ...play,
        sourceClaims: extraction.source_claims,
        imageSummary: extraction.image_summary
      }),
      event: visible(play.event || extraction.event, ''),
      market: visible(play.market || extraction.market, ''),
      terms: [...new Set([play.selection, play.line, !play.selection && !play.line ?
        play.odds_american : publicOdds(play, packet, plays.length)]
        .filter((value) => typeof value === 'string' && value.trim())
        .map((value) => value.trim())
        .filter((value, index, values) => !values.slice(0, index).some((prior) => normalizedText(prior).includes(normalizedText(value)))))]
        .join(' '),
      units: visible(play.units, '')
    }))
    .filter((play) => play.terms);
}

function normalizedText(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim()
    .replace(/\byds?\b/g, 'yards');
}

function playerNameFromText(text) {
  const nameToken = "(?:[A-Z]{2,}|[A-Z](?:\\.[A-Z])+|[A-Z][a-z'’-]{1,})";
  const match = String(text || '').match(new RegExp(`\\b(${nameToken}(?:\\s+${nameToken}){1,3})\\b`));
  return match
    ? match[1].replace(/\s+(?:Over|Under|Anytime|To|First|Last|Hit|Home|Run|Runs|Points?|Receptions?|Receiving|Rushing|Passing|Strikeouts?|Earned|Hits?|Walks?|Bases?)\b.*$/i, '').trim()
    : '';
}

function playerNameFromPlay(play) {
  const explicit = visible(play?.playerName || play?.player_name, '');
  if (explicit && !/^player$/i.test(explicit)) return explicit;

  // Older saved cards did not have player_name. Preserve cards whose
  // selection already visibly starts with a real-looking full name, but do
  // not guess a name from a bare "Over 5.5 K's" type of market.
  const selection = visible(play?.selection, '');
  const selectionName = playerNameFromText(selection);
  if (selectionName && !/^(?:Over|Under|Anytime|Player|Team|Total|First|Last|To|Hit|Home|Run|Runs|Points?|Receptions?|Receiving|Rushing|Passing|Strikeouts?|Earned|Hits?|Walks?|Bases?)\b/i.test(selectionName)) return selectionName;

  // Some image extractors put the player and team in the play event instead
  // of player_name. Recover only the explicit name before a team marker.
  const event = visible(play?.event, '');
  const eventName = event.match(/^(.+?)\s+[—-]\s+.+(?:\([A-Z]{2,4}\))?$/)?.[1]?.trim() || '';
  if (eventName && playerNameFromText(eventName)) return playerNameFromText(eventName);

  // Older packets sometimes put the name in a source claim while leaving the
  // selection as only "Over" or "Under". Use a claim only when it repeats
  // the visible line/market, never from an unrelated sentence.
  const claims = Array.isArray(play?.sourceClaims) ? play.sourceClaims : [];
  const playerPropClaim = /(?:strikeouts?|\bks?\b|earned runs?|\ber\b|hits? allowed|total bases?|\btb\b|receptions?|receiving|rushing|passing|points?|rebounds?|assists?|home runs?|\brbi\b)/i;
  const lineMatches = claims.filter((claim) => play?.line
    && String(claim || '').toLowerCase().includes(String(play.line).toLowerCase())
    && playerPropClaim.test(String(claim || ''))
    && playerNameFromText(claim));
  const marketMatches = claims.filter((claim) => playerPropClaim.test(String(claim || '')) && playerNameFromText(claim));
  const matchingClaim = lineMatches[0] || (lineMatches.length === 0 && marketMatches.length === 1 ? marketMatches[0] : undefined);
  return matchingClaim ? playerNameFromText(matchingClaim) : '';
}

function publicPlayTerm({ terms, selection, playerName, line, oddsAmerican, event, sourceClaims }) {
  const namedPlayer = playerNameFromPlay({ selection, playerName, line, event, sourceClaims });
  const baseSelection = selection || terms || '';
  const explicitPlayer = visible(playerName, '');
  const selectionIncludesName = namedPlayer && normalizedText(baseSelection).includes(normalizedText(namedPlayer));
  const shouldReorderPlayer = Boolean(explicitPlayer && selectionIncludesName && !normalizedText(baseSelection).startsWith(normalizedText(namedPlayer)));
  const selectionWithoutName = shouldReorderPlayer
    ? baseSelection.replace(new RegExp(`\\b${namedPlayer.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')}\\b`, 'i'), '').replace(/\\s{2,}/g, ' ').trim()
    : baseSelection;
  // A source sometimes reads a prop backwards ("Over 17.5 Bryan Woo Outs").
  // Put the named player first so the public card always has a usable play
  // line rather than relying on Kobe to mentally reformat it.
  const base = namedPlayer && (!selectionIncludesName || shouldReorderPlayer)
    ? `${namedPlayer} ${selectionWithoutName}`.trim()
    : baseSelection;
  const cleanBase = base.replace(/\s{2,}/g, ' ').trim();
  const includesLine = line && normalizedText(cleanBase).includes(normalizedText(line));
  const includesOdds = oddsAmerican && normalizedText(cleanBase).includes(normalizedText(oddsAmerican));
  const requiresEvent = /^(?:over|under|o\s*\/\s*u|nrfi|yrfi|btts|yes|no)\b/i.test(cleanBase);
  const eventContext = requiresEvent && event ? `— ${event}` : '';
  return [cleanBase, includesLine ? '' : line, eventContext, oddsAmerican && !includesOdds ? `(${oddsAmerican})` : '']
    .filter(Boolean)
    .join(' ');
}

function sourceTerms(packet) {
  return visiblePlays(packet).map(({ terms, units }) => `${terms}${units ? ` (${units})` : ''}`);
}

function isTermsOnlyMode(packet) {
  return ['terms_only', 'monitored_terms'].includes(packet.source?.publish_mode);
}

function monitoredTermsPacket(packet) {
  return {
    ...packet,
    source: { ...packet.source, publish_mode: 'monitored_terms' },
    approval: { ...packet.approval, image_url: null }
  };
}

function independentWriteupPacket(packet) {
  return {
    ...packet,
    source: { ...packet.source, publish_mode: 'independent_writeup' },
    approval: { ...packet.approval, image_url: null }
  };
}

function isIndependentWriteup(packet) {
  return packet.source?.publish_mode === 'independent_writeup';
}

function isPlayerProp(play) {
  // Detect individual stat markets without mistaking a source caption for a play.
  return /\b(?:strikeouts?|k'?s|walks?(?: allowed)?|hits?|total bases?|rbi|runs?|stolen bases?|outs?|earned runs?|points?|rebounds?|assists?|three[- ]pointers?|threes?|blocks?|steals?|passing\s+(?:yards?|yds?)|rushing\s+(?:yards?|yds?)|receiving\s+(?:yards?|yds?)|receptions?|sacks?|shots?(?: on goal)?|goals?|saves?)\b/i.test(play?.terms || '');
}

function requiresNamedPlayer(play) {
  const terms = play?.terms || '';
  if (!isPlayerProp(play)) return false;
  // A source-supplied teaser can say “7 point” while naming the team spread
  // and game total. This is not an unnamed individual-player points prop.
  if (/\bteaser\b/i.test(terms) && /[A-Za-z]+\s+[+-]\d+(?:\.\d+)?/.test(terms)) return false;
  // Team sides/totals can contain words such as points or runs. They are not
  // individual-player props and therefore do not need an athlete name.
  if (/\bteam\b|\bgame\s+total\b|\btotal\s+points\b|\b(?:vs?\.?|@)\b|\//i.test(terms)) return false;
  return true;
}

function hasExplicitBettingMarket(play) {
  const terms = play?.terms || '';
  // A price is not a wager. The old numeric spread fallback also matched a
  // bare extracted price such as "-115", creating an approvable empty card.
  if (/^(?:[+-]\s*\d{2,4})(?:\s+[+-]\s*\d{2,4})*$/.test(terms.trim())) return false;
  return /\b(?:over|under|o\s*\/\s*u|moneyline|\bml\b|spread|nrfi|yrfi|btts|to hit|anytime|team total|yes|no)\b|\bby\s+(?:ko(?:\s*\/\s*tko)?|tko|submission|decision)\b|\b[ou]\s*\d+(?:\.\d+)?|(?:^|[\s(])[+-]\s*\d+(?:\.\d+)?/i.test(terms)
    || /\d+(?:\.\d+)?\+\s+(?:receiving|rushing|passing)\s+yards\b/i.test(terms)
    || (/\bparlay\b/i.test(terms) && /[A-Za-z]+\s*[\/+]\s*[A-Za-z]+/.test(terms));
}

function isGenericMarketWithoutEvent(play) {
  return !hasNamedPlayer(play) && /^(?:over|under|o\s*\/\s*u|nrfi|yrfi|btts|yes|no)\b/i.test((play?.terms || '').trim()) && !visible(play?.event, '');
}

function isContextFreeExclusiveSelection(play) {
  // Terms-only member posts show the selection line, not a separate event
  // field. Even if extraction stored a matchup elsewhere, "Over 66.5 -110"
  // leaves members unable to identify the wager they are being offered.
  const selection = visible(play?.selection, '')
    .replace(/(?:^|\s)\(?[+-]\d{2,4}\)?(?=\s|$)/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:u|units?)\b/gi, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ').trim();
  return /^(?:(?:over|under|o\s*\/\s*u)\s*\d+(?:\.\d+)?(?:\s+(?:points?|pts|yards?|yds|runs?|hits?|rebounds?|reb|assists?|ast|pra|threes?|goals?|shots?|saves?))?|(?:ml|moneyline|spread))$/i.test(selection);
}

function isUnnamedBareProp(play) {
  return !play?.market && /^(?:over|under)\b/i.test(play?.terms || '');
}

function hasNamedPlayer(play) {
  return Boolean(playerNameFromPlay(play));
}

function supportContext(packet) {
  const extraction = packet.analysis?.extraction || {};
  const plays = Array.isArray(extraction.plays) && extraction.plays.length
    ? extraction.plays
    : [extraction];
  return [...new Set([
    ...publicPickTerms(packet),
    extraction.event,
    ...plays.map((play) => play?.event)
  ].filter((value) => typeof value === 'string' && value.trim()).map(normalizedText))];
}

function namedPhrases(text) {
  // This is deliberately conservative: only multi-word proper names are used
  // to identify an unrelated player/person. Team names such as Florida State
  // remain valid when they are part of the card's event context.
  return [...String(text || '').matchAll(/\b[A-Z][A-Za-z'’.-]{2,}(?:\s+[A-Z][A-Za-z'’.-]{2,})+\b/g)]
    .map((match) => normalizedText(match[0]))
    .filter(Boolean);
}

function hasUnrelatedNamedEntity(note, packet) {
  const context = supportContext(packet);
  // A generic team/game writeup has no player anchor to compare against. Do
  // not reject its matchup facts merely because they contain a team name.
  const hasPlayer = visiblePlays(packet).some(hasNamedPlayer);
  if (!hasPlayer) return false;
  return namedPhrases(note).some((phrase) => !context.some((anchor) => anchor.includes(phrase) || phrase.includes(anchor)));
}

function looksLikeSelection(note) {
  const normalized = normalizedText(note);
  if (/^[+-]?\d{2,4}(?:\s+[a-z]+)?$/.test(normalized)) return true;
  // Headers and board entries copied from a larger card are not a reason for
  // this pick. They were the source of cards that looked like writeups but
  // merely listed other bets (for example, "Spread: Iowa -14").
  if (/^(?:spread|total|player props?|o\s*\/\s*u|moneyline|ml|nrfi|yes|no)\s*[:·-]/i.test(String(note || '').trim())) return true;
  if (/^[+-]?\d+(?:\.\d+)?%?\s*(?:edge|ev)\b/i.test(String(note || '').trim())) return true;

  // A copied betting selection is not a breakdown. Preserve factual lines
  // such as "Over in 5 straight" and "Went over 20 points in 6 games".
  const hasHistoricalContext = /\b(?:in|of|last|past|previous|straight|games?|starts?|matchups?|season|seasons|rate|average|averaged|allowed|rank(?:ed|s)?|without|since|against)\b/.test(normalized);
  if (/\b(?:to hit|to score|to record|anytime)\b/.test(normalized) && !hasHistoricalContext) return true;
  if (/^(?:[a-z][a-z0-9'’-]*\s+){0,5}(?:over|under)\s+\d/.test(normalized) && !hasHistoricalContext) return true;
  if (/^(?:[a-z][a-z0-9'’-]*\s+){1,5}(?:o|u)\s*\d/.test(normalized) && !hasHistoricalContext) return true;
  return false;
}

function looksLikeEngagementBait(note) {
  const raw = String(note || '');
  const normalized = normalizedText(raw);
  // Keep approval cards about the wager. Social calls-to-action such as
  // "150 ❤️s if you want some parlays" are not evidence, even when emoji
  // normalization leaves only a stray "s" between the number and phrase.
  if (/[❤♥]/u.test(raw) && /\bif\s+you\s+want\b/i.test(raw)) return true;
  if (/^\d{1,6}\s+s?\s*if\s+you\s+want\b/.test(normalized)) return true;
  if (/\bif\s+you\s+want\s+(?:some\s+)?(?:parlays?|plays?|picks?|cards?)\b/.test(normalized)) return true;
  if (/\b(?:likes?|hearts?|reposts?|retweets?|comments?|replies|follows?|shares?|bookmarks?)\b.*\b(?:for|if\s+you\s+want|to\s+(?:get|unlock|see))\b/.test(normalized)) return true;
  return false;
}

function isUsefulSupport(note, pickTerms, packet) {
  const normalized = normalizedText(note);
  if (!normalized) return false;
  if (/^#[\w]+\s+(?:vs\.?\s+)?#[\w]+$/i.test(String(note || '').trim())) return false;
  if (looksLikeEngagementBait(note)) return false;
  if (/\b(?:pick of the day|play of the day|best bet|easy winner|cash|sweep|lock|banger|bang bang|two leg|2 leg|parlays?|lets catch|let s catch|lets go|let s go|winner|profit|payout|refund|power play|ladder|make \d+\s*x|\d+\s*\$?\s*to\s+(?:win|one person)|you(?:'|’)ll love|you gonna love|like the demons|link on post|slide for|nfl is back|football is back|baseball is back|nba is back|nhl is back)\b/.test(normalized)) return false;
  if (/^\d{1,2}\s\d{2}\s*(?:am|pm)?\b/.test(normalized)) return false;
  // A source post can mix a genuine bet graphic with timeline chatter,
  // promotional tooling, or a general sports rant. None of that is pick
  // analysis, even if an extractor happens to attach it to the card.
  if (/\b(?:timeline|scamball|lawsuits?|pencil pushers?|executives?|headed to prison|done with gambling|changed the baseballs?|new batch of baseballs|contact[- ]quality|statcast|sportsbooks?|fanduel|draftkings|mlbhr|dfs|optimizer|prizepicks|free player prop trend tool|hit trends include|full card includes|saturday.?s \d+ legger|officially in (?:the )?.* era|i just scrolled|it(?:'|’)s gonna be|we are officially|cashed|finished|celebrat(?:e|ing)|biggest wins?|claimed my|praise the lord|don.?t run parlays|will move to|calm \d+\s*-\s*\d+)\b/i.test(note)) return false;
  if (pickTerms.some((term) => normalized === normalizedText(term))) return false;
  if (looksLikeSelection(note)) return false;
  if (hasUnrelatedNamedEntity(note, packet)) return false;
  return true;
}

function cleanEvidenceClaim(claim) {
  let text = String(claim || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/^(?:\s*(?:[-•*]|\d+[.)])\s*)?✅\s*/, '')
    // A numbered bullet needs whitespace after its marker. Without that,
    // "16.4 PPG" loses "16." and publishes the false claim "4 PPG".
    .replace(/^\s*(?:[-•*]\s+|\d+[.)]\s+)/, '')
    .trim()
    .replace(/[.\s]+$/, '');
  // Supporting research is stored with its source URL for audit, but Kobe's
  // member-facing preview should read like a clean writeup—not like a scraped
  // stat table. Remove parenthetical source labels and raw field aliases while
  // retaining parenthetical facts that are actually part of the claim.
  text = text.replace(/\s*\(([^)]*)\)/g, (whole, contents) => {
    const sourceLabel = /\b(?:team\s+(?:cumulative\s+)?stat(?:istic)?s?|team\s+stats?\s+page|stats?\s+page|schedule(?:\s+lists?)?|scoreboard|standings|box\s+score|espn|official|source|data)\b/i;
    const rawFieldAlias = /\b(?:opponents?\s+)?ppg\s*=|\b[A-Za-z][A-Za-z\s]{2,}\s*=\s*[-+]?\d/;
    return sourceLabel.test(contents) || rawFieldAlias.test(contents) ? '' : whole;
  });
  text = text.replace(/\b(?:according to|per)\s+(?:espn|cbs\s+sports?|nfl\.com|patriots\.com|sports[- ]reference|pro[- ]football[- ]reference|yahoo\s+sports?|fox\s+sports?|bleacher\s+report)\s*,?\s*/ig, '');
  text = text.replace(/\b(?:espn|cbs\s+sports?|nfl\.com|patriots\.com|sports[- ]reference|pro[- ]football[- ]reference|yahoo\s+sports?|fox\s+sports?|bleacher\s+report)\b\s*/ig, '');
  // Source URLs and citation wrappers are audit-only metadata. They must not
  // leak into Kobe's clean writeup bullets, even when a research response
  // returns them inline instead of in its structured source_url field.
  text = text.replace(/\[[^\]]*\]\(https?:\/\/[^)]+\)/ig, '');
  text = text.replace(/https?:\/\/\S+/ig, '');
  text = text.replace(/\s*(?:[-–—|]\s*)?(?:source|reference|citation)\s*:\s*$/i, '');
  text = text.replace(/\s*(?:[-–—|]\s*)?(?:via|from)\s*$/i, '');
  // Removing an inline URL can leave a broken trailing clause such as
  // "..., including 82 yards at". Keep the complete statistic before the
  // comma and drop only the fragment that depended on the removed link.
  text = text.replace(/,\s+(?:including|with)\b[^,;:.!?]*\b(?:at|via|from|to)\s*$/i, '');
  return text.replace(/\s{2,}/g, ' ').replace(/\s+([,:;])/g, '$1').trim().replace(/[.\s·|–—-]+$/, '');
}

function sourceEvidence(packet) {
  const extraction = packet.analysis?.extraction || {};
  const pickTerms = publicPickTerms(packet);
  // Kobe may correct the supporting copy, never the structured wager terms.
  if (Array.isArray(packet.approval?.edited_evidence)) {
    return [...new Set(packet.approval.edited_evidence.map(cleanEvidenceClaim).filter(Boolean))]
      .filter((claim) => !/https?:\/\/|<@/i.test(claim))
      .filter((claim) => isUsefulSupport(claim, pickTerms, packet))
      .slice(0, MAX_WRITEUP_EVIDENCE);
  }
  // Regular writeups may include focused research support. It is cleaned below
  // so the member-facing card contains facts, not source credits or URLs.
  const playClaims = extraction.plays?.length === 1 && Array.isArray(extraction.plays[0].source_claims)
    ? extraction.plays[0].source_claims : extraction.source_claims;
  const claims = [
    ...(Array.isArray(playClaims) ? playClaims : []),
    ...(Array.isArray(extraction.supporting_notes) ? extraction.supporting_notes.map((note) => note?.text) : [])
  ];
  return [...new Set(claims
    .filter((claim) => typeof claim === 'string' && claim.trim())
    .filter((claim) => !isLegacySplit(packet) || legacyClaimAllowed(packet, claim))
    .map(cleanEvidenceClaim)
    .filter(Boolean)
    .filter((claim) => !/https?:\/\//i.test(claim)))]
    .filter((claim) => isUsefulSupport(claim, pickTerms, packet))
    .slice(0, MAX_WRITEUP_EVIDENCE);
}

function publicOdds(play, packet, count) {
  const { verifiedPlayOdds } = require('./per-play-odds');
  if (count > 1 || play.odds_scope || String(packet.source?.post_url || '').includes('2132875835766169750'))
    return verifiedPlayOdds(play, packet.source);
  return typeof play.odds_american === 'string' ? play.odds_american.trim() : '';
}

function publicPickTerms(packet) {
  const extraction = packet.analysis?.extraction || {};
  const plays = Array.isArray(extraction.plays) && extraction.plays.length
    ? extraction.plays
    : [extraction];
  return plays
    .map((play) => publicPlayTerm({
      selection: typeof play.selection === 'string' ? play.selection.trim() : '',
      playerName: typeof play.player_name === 'string' ? play.player_name.trim() : '',
      line: typeof play.line === 'string' ? play.line.trim() : '',
      oddsAmerican: publicOdds(play, packet, plays.length),
      event: typeof play.event === 'string' ? play.event.trim() : '',
      sourceClaims: extraction.source_claims
    }))
    .filter(Boolean);
}

function escapeDiscordInline(value) {
  return String(value || '').replace(/([\\`*_~|>])/g, '\\$1');
}

function withoutLeadingPlayer(term, playerName) {
  if (!term || !playerName) return term;
  const escaped = playerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const remainder = term.replace(new RegExp(`^${escaped}(?![A-Za-z])\\s*(?:[-–—:]\\s*)?`, 'i'), '').trim();
  return remainder || term;
}

function formattedWriteupTerms(packet) {
  const extraction = packet.analysis?.extraction || {};
  const plays = Array.isArray(extraction.plays) && extraction.plays.length
    ? extraction.plays
    : [extraction];
  return plays.flatMap((play) => {
    const term = publicPlayTerm({
      selection: typeof play.selection === 'string' ? play.selection.trim() : '',
      playerName: typeof play.player_name === 'string' ? play.player_name.trim() : '',
      line: typeof play.line === 'string' ? play.line.trim() : '',
      oddsAmerican: publicOdds(play, packet, plays.length),
      event: typeof play.event === 'string' ? play.event.trim() : '',
      sourceClaims: extraction.source_claims
    });
    const playerName = playerNameFromPlay({ ...play, sourceClaims: extraction.source_claims });
    const teamName = typeof play.verified_team_name === 'string' ? play.verified_team_name.trim()
      : typeof extraction.verified_team_name === 'string' ? extraction.verified_team_name.trim() : '';
    if (!term || !playerName || !teamName) return term ? [term] : [];
    return [
      `**${escapeDiscordInline(playerName)}**`,
      `*${escapeDiscordInline(teamName)}*`,
      withoutLeadingPlayer(term, playerName)
    ];
  });
}

function writeupDescription(packet) {
  // This is the single source of truth for regular approval and member posts:
  // exact prop terms first, then a blank line, then only relevant reasons.
  const terms = formattedWriteupTerms(packet);
  const evidence = sourceEvidence(packet);
  const extraction = packet.analysis?.extraction || {};
  const plays = Array.isArray(extraction.plays) && extraction.plays.length ? extraction.plays : [extraction];
  const metrics = preservesSourceMetrics(packet) ? plays.flatMap(play => sourceMetricLines(packet, play)) : [];
  return [
    ...terms,
    ...(evidence.length ? ['', ...evidence.map((claim) => `- ${claim}`)] : []),
    ...(metrics.length ? ['', ...metrics.map(line => `- ${line}`)] : [])
  ].join('\n');
}

function approvalCopySha256(copy) {
  return crypto.createHash('sha256').update(String(copy || '')).digest('hex');
}

function lockApprovalCopy(packet) {
  const copy = writeupDescription(packet);
  packet.approval = {
    ...(packet.approval || {}),
    exact_final_copy: copy,
    exact_final_copy_sha256: approvalCopySha256(copy)
  };
  return copy;
}

function assertApprovalCopyMatches(packet) {
  const locked = packet.approval?.exact_final_copy;
  const lockedHash = packet.approval?.exact_final_copy_sha256;
  if (!locked || !lockedHash) {
    throw new Error('This card predates the locked writeup format. Wait for the bot to refresh it before publishing.');
  }
  const rendered = writeupDescription(packet);
  if (locked !== rendered || approvalCopySha256(locked) !== lockedHash) {
    throw new Error('The pick changed after approval. A fresh approval card is required; nothing was published.');
  }
  return locked;
}

function assertCompleteWriteup(packet) {
  const count = sourceEvidence(packet).length;
  if (count < MIN_WRITEUP_EVIDENCE || count > MAX_WRITEUP_EVIDENCE) {
    throw new Error(`A writeup must contain ${MIN_WRITEUP_EVIDENCE}–${MAX_WRITEUP_EVIDENCE} verified, relevant evidence points.`);
  }
}

// A consistent display rating for writeups. It is a formatting score based on
// the amount of visible support in the approved source, not a prediction or a
// guarantee of the result.
function presentationConfidence(packet) {
  const evidenceCount = sourceEvidence(packet).length;
  if (evidenceCount >= 6) return 9;
  if (evidenceCount >= 5) return 8.5;
  if (evidenceCount >= 4) return 8;
  if (evidenceCount >= 3) return 7.5;
  return 7;
}

function originalCapperRequired(packet) {
  // Older queued Cody packets predate the source setting. Apply the same
  // attribution gate to them when approvals are refreshed after deploy.
  return packet.source?.original_capper_required === true
    || normalizedText(packet.source?.handle) === 'codybrownbets';
}

function sourceCapperName(packet) {
  if (isIndependentWriteup(packet)) return '';
  if (packet.source?.publish_mode === 'monitored_terms' && !originalCapperRequired(packet)) {
    // This is the author of the monitored X post, not a guessed name from
    // model extraction. Terms-only repost feeds use the separate original-
    // capper validation below and must never inherit the feed's handle.
    const handle = String(packet.source?.handle || '').trim().replace(/^@/, '');
    return handle ? `@${handle}` : '';
  }
  const extractedName = packet.analysis?.extraction?.source_capper_name;
  if (visible(extractedName, '')) {
    const name = extractedName.trim();
    const sourceIdentities = [packet.source?.display_name, packet.source?.handle]
      .filter((value) => visible(value, ''))
      .map(normalizedText);
    // A terms-only monitor/repost account is never a valid substitute for the
    // individual capper. Treat an extraction that merely echoed that account
    // as unidentified rather than displaying misleading attribution.
    if ((isTermsOnlyMode(packet) || originalCapperRequired(packet))
      && (genericCapperHeading(name) || /^(?:anon(?:ymous)?|admin|moderator|unknown)$/i.test(name)
      || sourceIdentities.includes(normalizedText(name)))) return '';
    return name;
  }

  // A leak/repost feed is not the original capper. Its cards must hold rather
  // than falsely crediting the account that surfaced the image.
  if (isTermsOnlyMode(packet) || originalCapperRequired(packet)) return '';

  // Direct writeup sources are the original author, so their configured
  // display name remains an accurate fallback when no separate signature is
  // visible in the post itself.
  const displayName = packet.source?.display_name;
  if (visible(displayName, '')) return displayName.trim();
  const handle = packet.source?.handle;
  return visible(handle, '') ? `@${handle.trim()}` : '';
}

function assertPublishableExtraction(packet) {
  const extraction = packet.analysis?.extraction;
  if (packet.analysis?.status !== 'SOURCE_EXTRACTED' || !extraction?.is_pick_candidate) {
    throw new Error('This source card is not a verified pick candidate. Reject it or finish manual review first.');
  }
  if (isRetrospectivePropsList(packet.source?.text)) {
    throw new Error('This source is a historical prop list, not picks to place.');
  }
  if (!sourceCapperName(packet) && !isIndependentWriteup(packet)) {
    throw new Error('The original capper is not clearly visible, so this card cannot be published automatically.');
  }
  if (sourceTerms(packet).length === 0) {
    throw new Error('The play is not clearly visible, so this card cannot be published automatically.');
  }
  const plays = visiblePlays(packet);
  if (preservesSourceMetrics(packet)) {
    const extracted = extraction.plays?.length ? extraction.plays : [extraction];
    if (extracted.some(play => !String(play.selection || '').trim())) {
      throw new Error('Every source metric needs an identified play. Hold for source review.');
    }
    if (extracted.some(play => ambiguousFairPrice(packet, play))) {
      throw new Error('The extracted price matches source fair odds but no bookmaker quote is shown. Hold for price review.');
    }
    if (extracted.some(play => contradictoryBookPrice(packet, play))) {
      throw new Error('The extracted price conflicts with the source bookmaker quote. Hold for price review.');
    }
  }
  if (plays.some((play) => !/[A-Za-z]/.test(play.selection))) {
    throw new Error('The source shows a price without the selection it belongs to. Hold this card for source review.');
  }
  if (isTermsOnlyMode(packet) && plays.some(isContextFreeExclusiveSelection)) {
    throw new Error('The exclusive wager does not identify the game, team, or player in its member-facing selection.');
  }
  if (plays.some((play) => /^\s*(?:player props?:\s*)?(?:pass|no play|skip)\b/i.test(play.terms))) {
    throw new Error('The source does not contain a definitive play.');
  }
  if (plays.some((play) => !hasExplicitBettingMarket(play))) {
    throw new Error('The source does not show an explicit betting market.');
  }
  if (plays.some((play) => (requiresNamedPlayer(play) || isUnnamedBareProp(play)) && !hasNamedPlayer(play))) {
    throw new Error('A player prop must show the player’s full name before it can be approved or published.');
  }
  if (plays.some(isGenericMarketWithoutEvent)) {
    throw new Error('A total or game market must show the matchup before it can be approved.');
  }
}

function assertFreePickEligible(packet) {
  if (isTermsOnlyMode(packet)) {
    throw new Error('Free picks require Kobe’s original writeup or an independently verified breakdown. Monitoring-only source text and media cannot be republished.');
  }
  const plays = visiblePlays(packet);
  if (plays.some((play) => !/[A-Za-z]/.test(play.selection))) {
    throw new Error('A Free Pick needs the actual selection, not only its price.');
  }
  if (plays.length === 0 || !plays.every(hasExplicitBettingMarket)) {
    throw new Error('A Free Pick needs a clear betting market before it can be approved.');
  }
  if (plays.some((play) => (requiresNamedPlayer(play) || isUnnamedBareProp(play)) && !hasNamedPlayer(play))) {
    throw new Error('A player prop must show the player’s full name before it can be approved or published.');
  }
  if (plays.some(isGenericMarketWithoutEvent)) {
    throw new Error('A total or game market must show the matchup before it can be approved.');
  }
}

function buildSourcePickEmbed(packet, destinationLabel) {
  assertPublishableExtraction(packet);
  const terms = sourceTerms(packet);
  const termsOnly = isTermsOnlyMode(packet);
  const embed = {
    color: destinationLabel === 'FREE PICK' ? 0x2B90D9 : 0xD4AF37
  };

  // Other exclusives remain exactly as Kobe requested: capper name, visible
  // bets and units. The two requested source accounts also keep their own
  // labeled price/model/hit-rate details on the same approved member card.
  if (termsOnly) {
    // Private review cards deliberately mirror the eventual member post.
    // Never carry the original source image or invented confidence wording.
    const extraction = packet.analysis?.extraction || {};
    const extracted = extraction.plays?.length ? extraction.plays : [extraction];
    const renderedTerms = preservesSourceMetrics(packet)
      ? terms.flatMap((term, index) => [`• ${term}`, ...sourceMetricLines(packet, extracted[index]).map(line => `  ${line}`)])
      : terms.map(term => `• ${term}`);
    embed.description = [sourceCapperName(packet), ...renderedTerms].filter(Boolean).join('\n');
  } else {
    // Kobe's writeup layout: player prop, plain factual bullet points, and an
    // optional approved player image below it.
    embed.description = packet.approval?.exact_final_copy || writeupDescription(packet);
    // Never republish a source post graphic. A player image is optional and
    // must be supplied specifically for this approved publication.
    const imageUrl = packet.approval?.image_url;
    if (imageUrl) embed.image = { url: imageUrl };
  }
  if (preservesSourceMetrics(packet) && embed.description.length > 4096) {
    throw new Error('Source metrics exceed the Discord card limit. Hold for review rather than silently dropping them.');
  }
  return embed;
}

function buildSourcePickApprovalEmbed(packet, destinationLabel) {
  // Kobe approves the exact member-facing content. Source URLs and operational
  // metadata live only in the durable audit ledger, never in the card body.
  return buildSourcePickEmbed(packet, destinationLabel);
}

function buttonLabel(value, fallback) {
  const label = visible(value, fallback).replace(/\s+/g, ' ').trim();
  return label.slice(0, 80);
}

function researchHoldLabel(reason) {
  const value = String(reason || '');
  if (/STARTED_OR_FINISHED/i.test(value)) return 'Game already started · posting locked';
  if (/resolve the player.*roster/i.test(value)) return 'Player not verified on game roster';
  if (/enough relevant facts|insufficient verified evidence/i.test(value)) return 'Not enough verified ESPN research';
  if (/event|matchup|scheduled/i.test(value)) return 'Game could not be verified';
  return 'Verified research unavailable';
}

function reviewButtons(pickId, { testOnly = false, freeDisabled = false, paidOnly = false, prepareFree = false,
  showEdit = !paidOnly, freeLabel, paidLabel } = {}) {
  const components = [];
  if (!paidOnly) {
    components.push({ type: ComponentType.Button, style: ButtonStyle.Success, label: buttonLabel(freeLabel, 'Post to #daily-free-play'), custom_id: `source-review:${pickId}:free`, disabled: testOnly || freeDisabled });
  }
  components.push(
    { type: ComponentType.Button, style: ButtonStyle.Primary, label: buttonLabel(paidLabel, 'Post to paid channel'), custom_id: `source-review:${pickId}:paid`, disabled: testOnly },
    ...(prepareFree ? [{ type: ComponentType.Button, style: ButtonStyle.Secondary, label: 'Prepare as Free Pick', custom_id: `source-review:${pickId}:prepare-free`, disabled: testOnly }] : []),
    ...(showEdit ? [{ type: ComponentType.Button, style: ButtonStyle.Secondary, label: 'Edit details', custom_id: `source-review:${pickId}:edit`, disabled: testOnly }] : []),
    { type: ComponentType.Button, style: ButtonStyle.Danger, label: 'Reject', custom_id: `source-review:${pickId}:reject` }
  );
  return [{
    type: ComponentType.ActionRow,
    components
  }];
}

function expertOnlyButtonsFromMessage(rows) {
  const buttons = (rows || []).flatMap((row) => row?.components || row?.data?.components || [])
    .map((button) => button?.toJSON?.() || button?.data || button || {});
  const idFor = (button) => button.custom_id || button.customId || '';
  const paid = buttons.find((button) => /^source-review:.+:paid$/.test(idFor(button)));
  const reject = buttons.find((button) => /^source-review:.+:reject$/.test(idFor(button)));
  if (!paid || !reject) return null;
  const pickId = idFor(paid).split(':')[1];
  return [{
    type: ComponentType.ActionRow,
    components: [
      { type: ComponentType.Button, style: ButtonStyle.Primary, label: buttonLabel(paid.label, 'Post to #expert-picks'), custom_id: idFor(paid), disabled: Boolean(paid.disabled) },
      { type: ComponentType.Button, style: ButtonStyle.Secondary, label: 'Prepare as Free Pick', custom_id: `source-review:${pickId}:prepare-free`, disabled: Boolean(paid.disabled) },
      { type: ComponentType.Button, style: ButtonStyle.Danger, label: 'Reject', custom_id: idFor(reject), disabled: Boolean(reject.disabled) }
    ]
  }];
}

module.exports = {
  MAX_WRITEUP_EVIDENCE,
  MIN_WRITEUP_EVIDENCE,
  approvalCopySha256,
  assertApprovalCopyMatches,
  assertCompleteWriteup,
  assertFreePickEligible,
  assertPublishableExtraction,
  buildSourcePickApprovalEmbed,
  expertOnlyButtonsFromMessage,
  buildSourcePickEmbed,
  hasNamedPlayer,
  independentWriteupPacket,
  isIndependentWriteup,
  isPlayerProp,
  isTermsOnlyMode,
  lockApprovalCopy,
  monitoredTermsPacket,
  presentationConfidence,
  publicPickTerms,
  researchHoldLabel,
  reviewButtons,
  sourceCapperName,
  sourceEvidence,
  sourceTerms,
  visiblePlays,
  writeupDescription
};
