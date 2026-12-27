'use strict';

const GROUP_PRICE_POST = '2132875835766169750';
const normalize = value => String(value || '').toLowerCase().replace(/[^a-z0-9.+-]/g, '');

function verifiedPlayOdds(play, source = {}) {
  if (String(source.post_id) === GROUP_PRICE_POST ||
      String(source.post_url || '').includes(`/status/${GROUP_PRICE_POST}`)) return '';
  const price = String(play.odds_american || '').trim();
  // Existing packets need explicit textual evidence too; a shared image/header
  // price must never become an individual leg price through cache reuse.
  const evidence = play.odds_scope === 'individual' ? play.odds_evidence : source.text;
  if (play.odds_scope && play.odds_scope !== 'individual') return '';
  if (!/^[+-]\d{3,5}$/.test(price) || !evidence) return '';
  const selection = normalize(play.selection);
  const line = normalize(play.line);
  return String(evidence).split(/\r?\n/).some(row => {
    const text = normalize(row);
    return selection && text.includes(selection) && (!line || text.includes(line)) &&
      row.includes(price) && !/parlay|\bsgp\b|combined|boost/i.test(row);
  }) ? price : '';
}

function sanitizeExtraction(extraction, source) {
  const clean = play => ({ ...play, odds_american: verifiedPlayOdds(play, source) });
  return { ...clean(extraction), ...(Array.isArray(extraction.plays) ?
    { plays: extraction.plays.map(clean) } : {}) };
}
module.exports = { verifiedPlayOdds, sanitizeExtraction };
