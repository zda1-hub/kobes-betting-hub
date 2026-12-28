'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { normalize, day, key } = require('../lib/editorial');
const { sourcePacketPath } = require('../lib/wager-ledger');
const { sourceEvidence } = require('../lib/source-review');
const { UPGRADE_COPY } = require('./vip-access');

// One shared daily snapshot. Reopening /prop, changing rooms and restarting
// all expose the same two numbers. Never forward a source string to Discord.
function valid(s) {
  return ['play', 'source'].includes(s?.kind) && Number.isInteger(s.hits) &&
    Number.isInteger(s.n) && s.n >= 6 && s.n <= 30 && s.hits >= 0 && s.hits <= s.n;
}

function blindSplit(text) {
  const m = String(text).match(/^(?:[•*\s-]*)(?:hit|cashed|cleared|over|under)\s+(?:in\s+)?(\d{1,2})\s*(?:of\s+(?:the\s+)?last\s+|\/\s*L)(\d{1,2})(?:\s+(?:games|starts))?[.!\s]*$/i);
  if (!m) return null;
  const split = { kind: 'play', hits: Number(m[1]), n: Number(m[2]) };
  return valid(split) ? split : null;
}

async function select({ root, readRows, guild, experts, writeups, date }) {
  const rows = normalize(await readRows(), { guild, experts, writeups })
    .filter(r => r.wager_scope === 'individual' && r.date <= date)
    .sort((a,b) => Date.parse(b.published_at) - Date.parse(a.published_at));
  const splits = [];
  for (const row of rows.filter(r => r.date === date)) {
    const file = sourcePacketPath(root, row.pick_id);
    if (!file) continue;
    try {
      const packet = JSON.parse(await fs.readFile(file, 'utf8'));
      if (packet.pick_id !== row.pick_id) continue;
      for (const text of sourceEvidence(packet)) {
        const split = blindSplit(text);
        if (split) splits.push(split);
      }
    } catch (e) { if (e.code !== 'ENOENT') console.warn('Trend evidence unavailable', e.code || e.name); }
  }
  // Fallback is explicitly a historical source trend, never a player prop.
  if (!splits.length) {
    const groups = new Map();
    for (const row of rows) {
      if (row.date === date || Date.parse(date) - Date.parse(row.date) > 30 * 86400000 ||
          !['W','L'].includes(row.outcome) || row.source === 'Unattributed') continue;
      const id = key(row.source);
      if (!id) continue;
      const split = groups.get(id) || { kind:'source', n:0, hits:0 };
      if (split.n >= 10) continue;
      split.n++;
      if (row.outcome === 'W') split.hits++;
      groups.set(id,split);
    }
    splits.push(...[...groups.values()].filter(s => s.n === 10));
  }
  return splits.sort((a,b) => b.hits/b.n - a.hits/a.n || b.n-a.n)[0];
}

async function dailyPreview(options) {
  const date = day((options.now || new Date()).toISOString());
  const dir = path.join(options.root, 'trends', 'blind-preview');
  const file = path.join(dir, date + '.json');
  const load = async () => {
    const s = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!valid(s)) throw Error('Invalid trend snapshot');
    return s;
  };
  try { return await load(); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const selected = await select({...options, date});
  if (!selected) return null;
  await fs.mkdir(dir, {recursive:true, mode:0o700});
  // Atomic first writer wins, even if two workers handle the first click.
  const tmp = path.join(dir, randomUUID()+'.tmp');
  await fs.writeFile(tmp, JSON.stringify(selected), {flag:'wx',mode:0o600});
  try { await fs.link(tmp,file); }
  catch(e) { if(e.code !== 'EEXIST') throw e; }
  finally { await fs.unlink(tmp); }
  return load();
}

function previewCopy(s) {
  if (!valid(s)) return 'no verified trend yet. check back later.\n'+UPGRADE_COPY;
  const label = s.kind === 'play' ? 'one play on today’s board' : 'one source’s last 10 graded plays';
  return 'today’s free look • '+label+'\n'+s.hits+' of '+s.n+' hit ('+Math.round(100*s.hits/s.n)+'%). new one tomorrow.\n'+UPGRADE_COPY;
}
module.exports = { blindSplit, dailyPreview, previewCopy };
