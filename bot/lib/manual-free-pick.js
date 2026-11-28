const TERMINAL_ODDS = /\(\s*([+-]\d{3,4})(?:\s+([A-Za-z][A-Za-z0-9 .&'-]{1,30}))?\s*\)\s*:?\s*$/;

function unformatHeader(value) {
  const header = String(value || '').trim();
  if (header.startsWith('**') && header.endsWith('**')) return header.slice(2, -2).trim();
  if (header.startsWith('__') && header.endsWith('__')) return header.slice(2, -2).trim();
  return header;
}

function normalizeSelection(value) {
  return String(value || '')
    .replace(/:\s*$/, '')
    .replaceAll('−', '-')
    .replace(/\bO(?=\d)/i, 'OVER ')
    .replace(/\bU(?=\d)/i, 'UNDER ')
    .replace(TERMINAL_ODDS, '')
    .trim();
}

function manualFreePickRecord(message, { operatingDate, guildId, channelId, approverIds }) {
  if (!message?.id || !message?.content || message.author?.bot) return null;
  if (!approverIds?.has(String(message.author?.id || ''))) return null;
  if (String(message.channelId || '') !== String(channelId || '')) return null;

  const rawLines = String(message.content).split(/\r?\n/);
  const lines = rawLines.map((line) => line.trim()).filter(Boolean);
  if (lines.length < 3) return null;
  // Discord displays a bold pick title without the Markdown markers. Inspect
  // the same visible terms here so a legitimate manual post is not silently
  // skipped before website and X delivery.
  const header = unformatHeader(lines[0]);
  const evidence = lines.filter((line) => /^[-•*]\s+\S/.test(line)).map((line) => line.replace(/^[-•*]\s+/, '').trim());
  const marketPattern = /\b(?:over|under|receptions?|receiving\s+yards?|rushing\s+(?:yards?|attempts?)|attempts?|carries|touchdowns?|tds?|completions?|interceptions?|sacks?|targets?|longest\s+(?:reception|rush)|anytime\s+(?:touchdown|td)|to\s+score)\b|\b[ou]\s*\d/i;
  const price = header.replaceAll('−', '-').match(TERMINAL_ODDS);
  const odds = price?.[1] || '';
  const sportsbook = price?.[2]?.trim() || '';
  const selection = `${normalizeSelection(header)}${sportsbook ? ` at ${sportsbook}` : ''}`;
  const line = selection.match(/\b(?:OVER|UNDER)\s*(\d+(?:\.\d+)?)/i)?.[1] || '';
  if (!marketPattern.test(header) || !odds || evidence.length < 2 || selection.length > 256) return null;

  const event = unformatHeader(lines.slice(1).find((line) => !/^[-•*]\s+/.test(line)) || '').replace(/:\s*$/, '').trim();
  const basketballProp = /\b(?:OVER|UNDER)\s*\d+(?:\.\d+)?\s+(?:points|rebounds|assists)\b/i.test(selection)
    && !/\b(?:rushing|rush attempts?|receiving|passing|touchdown|field goals)\b/i.test(selection);
  const sport = basketballProp ? 'basketball' : 'football';
  const league = basketballProp ? '' : 'NFL';
  const createdAt = message.createdAt instanceof Date ? message.createdAt : new Date(message.createdTimestamp || Date.now());
  const date = operatingDate(createdAt);
  const pickId = `discord-manual-free-${message.id}`;
  const postReference = `https://discord.com/channels/${guildId}/${channelId}/${message.id}`;
  const publishedAt = createdAt.toISOString();
  const authorId = String(message.author.id);
  return {
    row: {
      pick_id: pickId, operating_date: date, event, sport, league, market: 'player_prop',
      selection, published_line: line, published_odds_american: odds, units_risked: '', source_name: 'Kobe',
      credit_text: 'Kobe manual Free Pick', approver: authorId, approved_at: publishedAt, published_by: authorId,
      published_at: publishedAt, destination: '#free-picks', post_reference: postReference, status: 'PUBLISHED',
    },
    packet: {
      pick_id: pickId,
      source: { publish_mode: 'independent_writeup', post_url: postReference },
      approval: { exact_evidence: evidence },
      analysis: { extraction: { sport, league, event, selection, line, odds_american: odds, sportsbook, units: '', source_claims: evidence } },
    },
  };
}

module.exports = { manualFreePickRecord, normalizeSelection };
