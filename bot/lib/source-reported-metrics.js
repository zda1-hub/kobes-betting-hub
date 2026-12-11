// These two source cards carry model and historical percentages that the
// standard pick formatter intentionally omits. Keep their claims attached to
// the exact extracted play; never turn a model's fair price into a book quote.
const METRIC_SOURCES = new Set(['propfarmhq', 'myspariedge']);

function supported(packet) {
  return METRIC_SOURCES.has(String(packet.source?.handle || '').replace(/^@/, '').toLowerCase());
}

function claimsForPlay(packet, play) {
  if (!supported(packet)) return [];
  const extraction = packet.analysis?.extraction || {};
  const plays = Array.isArray(extraction.plays) && extraction.plays.length ? extraction.plays : [extraction];
  // A parent card's unscoped claims may belong to another athlete. Split
  // packets already carry their own scoped claims from isolatePlayPacket.
  const claims = Array.isArray(play.source_claims) ? play.source_claims
    : plays.length === 1 ? extraction.source_claims : [];
  return Array.isArray(claims) ? claims.filter(claim => typeof claim === 'string') : [];
}

function sourceMetricLines(packet, play) {
  const claims = claimsForPlay(packet, play);
  if (!claims.length) return [];
  const lines = [];
  for (const claim of claims) {
    const text = claim.trim();
    let match;
    if (String(packet.source?.handle || '').toLowerCase() === 'myspariedge') {
      match = text.match(/\b(?:model|projection|probability)\s*[:=-]?\s*(\d{1,2}(?:\.\d+)?%)(?!\w)/i)
        || text.match(/\b(\d{1,2}(?:\.\d+)?%)\s*(?:model|probability)\b/i);
      if (match) lines.push(`source model probability: ${match[1]}`);
      match = text.match(/\bfair(?:\s+odds|\s+price)?\s*[:=-]?\s*([+-]\d{2,4})\b/i);
      if (match) lines.push(`source fair odds: ${match[1]}`);
      match = text.match(/\b(?:book|sportsbook|offered)\s*[:=-]?\s*([+-]\d{2,4})\b/i);
      if (match) lines.push(`source book price: ${match[1]}`);
      match = text.match(/\b(?:edge|ev)\s*[:=-]?\s*(\d{1,2}(?:\.\d+)?%)(?!\w)/i)
        || text.match(/\b(\d{1,2}(?:\.\d+)?%)\s*(?:edge|ev)\b/i);
      if (match) lines.push(`source-reported edge: ${match[1]}`);
    }
    if (/\b(?:hit\s*rate|last\s*\d+|past\s*\d+|\d+\s*\/\s*\d+(?:\s*(?:games?|starts?|home|away))?)\b/i.test(text)
      && /(?:\d{1,3}(?:\.\d+)?%|\b\d+\s*\/\s*\d+\b)/.test(text)
      && !/https?:\/\/|\b(?:profit|guarantee|lock|parlay)\b/i.test(text)) {
      lines.push(`source hit rate: ${text.replace(/^[•\s-]+/, '').slice(0, 180)}`);
    }
  }
  return [...new Set(lines)].slice(0, 5);
}

function ambiguousFairPrice(packet, play) {
  if (!supported(packet)) return false;
  const odds = String(play.odds_american || '').trim();
  if (!/^[+-]\d{2,4}$/.test(odds)) return false;
  const claims = claimsForPlay(packet, play);
  return claims.some(claim => new RegExp(`\\bfair(?:\\s+odds|\\s+price)?\\s*[:=-]?\\s*${odds.replace('+', '\\+')}\\b`, 'i').test(claim))
    && !claims.some(claim => /\b(?:book|sportsbook|offered)\s*[:=-]?\s*[+-]\d{2,4}\b/i.test(claim));
}

function contradictoryBookPrice(packet, play) {
  if (!supported(packet)) return false;
  const odds = String(play.odds_american || '').trim();
  if (!/^[+-]\d{2,4}$/.test(odds)) return false;
  const bookPrices = claimsForPlay(packet, play).flatMap(claim => {
    const match = claim.match(/\b(?:book|sportsbook|offered)\s*[:=-]?\s*([+-]\d{2,4})\b/i);
    return match ? [match[1]] : [];
  });
  return bookPrices.length > 0 && !bookPrices.includes(odds);
}

module.exports = { supported, sourceMetricLines, ambiguousFairPrice, contradictoryBookPrice };
