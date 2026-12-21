const { createHash } = require('node:crypto');
const { isPublishedRow } = require('./recap');
const { verified } = require('./free-pick-results');
const { distinctCapperWagers } = require('./capper-recap');
const { resultFor } = require('./pick-log');

const MARKER = 'KBH daily-highlight-v1';

function previousArizonaDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const date = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return new Date(Date.UTC(+date.year, +date.month - 1, +date.day) - 86400000).toISOString().slice(0, 10);
}

function windowStart(endDate) {
  return new Date(Date.parse(`${endDate}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10);
}

function cleanName(value) {
  return String(value || '').replace(/[\r\n@<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50);
}

function buildDailyHighlight(rows, endDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate) || Number.isNaN(Date.parse(`${endDate}T00:00:00Z`))) throw new Error('Expected a valid Arizona date.');
  const startDate = windowStart(endDate);
  const published = rows.filter(row => isPublishedRow(row) && row.operating_date >= startDate && row.operating_date <= endDate && row.wager_scope === 'individual');
  const groups = new Map();
  for (const row of published) {
    const name = cleanName(row.source_name);
    if (!name) continue;
    const key = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!key) continue;
    const group = groups.get(key) || { name, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  const records = [];
  for (const group of groups.values()) {
    const entries = distinctCapperWagers(group.rows);
    const pending = entries.filter(entry => entry.conflicting || !verified(entry.row)
      || !/^https?:\/\/\S+/.test(String(entry.row.result_verified_source || '').replace(/^Verified final result:\s*/i, ''))).length;
    if (pending) continue; // Never highlight an incomplete source record.
    const settled = entries.map(entry => entry.row).filter(row => ['W', 'L'].includes(resultFor(row)));
    const wins = settled.filter(row => resultFor(row) === 'W').length;
    const losses = settled.length - wins;
    if (settled.length < 10 || wins / settled.length < 0.7) continue;
    records.push({ name: group.name, wins, losses, sample: settled.length,
      references: [...new Set(settled.map(row => row.post_reference))].slice(0, 5) });
  }
  records.sort((a, b) => b.wins / b.sample - a.wins / a.sample || b.sample - a.sample || a.name.localeCompare(b.name));
  const chosen = records.slice(0, 2);
  if (!chosen.length) return { status: 'NO_VERIFIED_STANDOUT', startDate, endDate, published: published.length, records: [] };
  const lines = chosen.map(record => `${record.name}: ${record.wins}-${record.losses} on ${record.sample} verified settled plays`).join('\n');
  // The draft covers yesterday. Offer a trial on Monday, Wednesday and Friday.
  const day = new Date(endDate + 'T00:00:00Z').getUTCDay();
  const offer = [0, 2, 4].includes(day)
    ? "\n\nwant the full card and the writeups behind the plays? try vip free for 2 days. card required, then $32.99/month unless you cancel before the trial ends.\n<https://kobesbettinghub.com/join?utm_source=discord&utm_medium=organic&utm_campaign=jan31_vip&utm_content=recap_" + endDate + ">"
    : '';
  const text = `some numbers from the last 7 days caught my eye 👀\n\n${lines}\n\nthat's the full verified record for each source in this window, losses included. every play is in the tracker.${offer}\n\n21+ | not a guarantee`;
  const digest = createHash('sha256').update(JSON.stringify([endDate, chosen, text])).digest('hex').slice(0, 16);
  return { status: 'READY', startDate, endDate, published: published.length, records: chosen, text, digest,
    marker: `${MARKER} ${endDate} ${digest}` };
}

function payload(draft, decision = null) {
  const evidence = draft.records.flatMap(record => record.references.map(link => `${record.name}: ${link}`)).join('\n').slice(0, 950);
  return { allowedMentions: { parse: [] },
    content: decision ? `Daily highlight ${decision}. This was never auto-posted.` : 'Separate daily announcement draft for Kobe/Zakai. Approve the copy here, then post it manually if you want. Nothing auto-posts.',
    embeds: [{ color: 0xff7a1a, title: draft.example ? "VIP draft · free pick example · no qualifying standout" : `Verified highlights · ${draft.startDate}–${draft.endDate} MST`,
      description: draft.text, fields: [{ name: 'Private verification links', value: evidence || 'No links available.' }],
      footer: { text: draft.marker } }],
    components: decision ? [] : [{ type: 1, components: [
      { type: 2, style: 3, label: 'Approve copy', custom_id: `daily-highlight:approve:${draft.endDate}:${draft.digest}` },
      { type: 2, style: 4, label: 'Pass', custom_id: `daily-highlight:pass:${draft.endDate}:${draft.digest}` }
    ] }] };
}

function heldPayload(draft) {
  return { allowedMentions: { parse: [] },
    content: 'Daily best-stats check complete. No announcement copy is ready; the general recap still runs separately.',
    embeds: [{ color: 0x606b7d, title: `Best-stats check · ${draft.startDate}–${draft.endDate} MST`,
      description: 'No source met the verified standout rule today. A source needs at least 10 settled decisions, 70% wins, and verified final results for every distinct published wager in this window. Pending results are never presented as wins.',
      footer: { text: `${MARKER} ${draft.endDate} held` } }], components: [] };
}

function parseButton(id) {
  const match = /^daily-highlight:(approve|pass):(\d{4}-\d{2}-\d{2}):([a-f0-9]{16})$/.exec(id || '');
  return match && { action: match[1], date: match[2], digest: match[3] };
}

module.exports = { MARKER, buildDailyHighlight, payload, heldPayload, parseButton, previousArizonaDate };

// Yesterday's Arizona date keys the existing once-per-day private review.
function exampleDay(date) {
  return date >= '2026-12-20' && date < '2027-01-31' &&
    [0,2,4].includes(new Date(date+'T00:00:00Z').getUTCDay());
}
function exampleDraft(endDate, messages, botId, now = Date.now()) {
  if (!exampleDay(endDate)) return null;
  for (const m of messages) {
    const age = now - m.createdTimestamp;
    if (m.author.id !== botId || !(age >= 0 && age < 48*3600000)) continue;
    const match = /^\*\*([\p{L} .'’-]{2,50})\*\*\n\*[^\n]+\*\n((?:over|under) \d+(?:\.\d+)? [a-z +.-]{2,60}) \([+-]\d+\)\n\n-/iu.exec(m.embeds[0]?.description || '');
    if (!match) continue;
    const hook = {
      0: "what do you look at before taking a prop? here’s how we broke this one down.",
      2: "if you’ve only seen the line, take a minute to read the reasoning.",
      4: "curious what a writeup looks like? start with this free one."
    }[new Date(endDate+'T00:00:00Z').getUTCDay()];
    const text = hook+'\n\n'+match[1]+' '+match[2]+'\n'+m.url+
      "\n\nwant the full card and writeups? try vip free for 2 days. card required, then $32.99/month unless you cancel before the trial ends.\n<https://kobesbettinghub.com/join?utm_source=discord&utm_medium=organic&utm_campaign=jan31_vip&utm_content=example_"+endDate+">\n\n21+ | not a guarantee";
    const digest = createHash('sha256').update(text).digest('hex').slice(0,16);
    return { status:'READY', example:true, endDate, text, digest, marker: MARKER+' '+endDate+' '+digest,
      records:[{name:'Original free pick',references:[m.url]}] };
  }
  return null;
}
module.exports.exampleDay = exampleDay;
module.exports.exampleDraft = exampleDraft;
