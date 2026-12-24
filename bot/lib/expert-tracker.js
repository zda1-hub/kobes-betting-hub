const { isPublishedRow } = require('./recap');
const { verified } = require('./free-pick-results');
const { resultFor } = require('./pick-log');
const { distinctCapperWagers } = require('./capper-recap');
const { previousArizonaDate } = require('./daily-highlight');

const prefix = 'KBH expert recap';
const sample = r => r.W + r.L;
function record(r) {
  return sample(r) ? `${r.W}-${r.L} (${Number((100*r.W/sample(r)).toFixed(1))}%)` : 'no decisions';
}

function tracker(rows, start, end, expertId, writeups) {
  const groups = new Map();
  for (const row of rows) {
    if (!isPublishedRow(row) || !(row.operating_date >= start && row.operating_date <= end)) continue;
    const channel = String(row.post_reference).match(/^https:\/\/discord\.com\/channels\/\d+\/(\d+)\/\d+$/)?.[1];
    const ids = [channel, ...(row.publication_channel_ids || [])].filter(Boolean);
    const isWriteup = ids.some(id => writeups.includes(id));
    if (!isWriteup && !ids.includes(expertId)) continue;
    const name = String(row.source_name || '').replace(/[^\p{L}\p{N} .’'-]/gu,'').trim().slice(0,50);
    const key = isWriteup ? 'writeups' : 'expert:' + name.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
    const group = groups.get(key) || { name, key, days:new Map(), W:0, L:0, pending:0 };
    const day = group.days.get(row.operating_date) || [];
    day.push(row);
    group.days.set(row.operating_date, day);
    groups.set(key, group);
  }
  if (!groups.size) return null;
  const total = {W:0,L:0,P:0,V:0,pending:0};
  for (const group of groups.values()) {
    for (const day of group.days.values()) {
      for (const {row, conflicting} of distinctCapperWagers(day)) {
        if (row.wager_scope !== 'individual' || conflicting || !verified(row) ||
          !/^(?:Verified final result:\s*)?https?:\/\/\S+$/i.test(row.result_verified_source)) {
          group.pending++;
          total.pending++;
          continue;
        }
        const outcome = resultFor(row);
        total[outcome]++;
        if (outcome === 'W' || outcome === 'L') group[outcome]++;
      }
    }
  }
  const best = [...groups.values()].filter(r => r.key !== 'writeups' && r.key !== 'expert:' &&
    !r.pending && sample(r)>=10 && r.W/sample(r)>0.55)
    .sort((a,b) => b.W/sample(b)-a.W/sample(a) || sample(b)-sample(a) || a.name.localeCompare(b.name)).slice(0,2);
  const lines = [`📊 **EXPERT PICKS TRACKER** | ${start} to ${end} MST`, `${sample(total)} verified decisions`, ''];
  const rest = {...total};
  function show(label, r) {
    lines.push(`${label} ${record(r)}`);
    rest.W -= r.W;
    rest.L -= r.L;
  }
  best.forEach((r,i) => show((i ? '🥈 ' : '🥇 ') + '**' + r.name + '**', r));
  const writeup = groups.get('writeups');
  if (writeup) show('📝 **Kobe writeups**', writeup);
  if (sample(rest)) show(best.length ? 'Everyone else combined' : 'All experts', rest);
  lines.push('', '**Overall · ' + record(total) + '**',
    `Excluded · ${total.P} ${total.P === 1 ? 'push' : 'pushes'} · ${total.V} ${total.V === 1 ? 'void' : 'voids'} · ${total.pending} unresolved`);
  return lines.join('\n');
}

function dailyTracker({destination, guildId, channelFor, history, load, expertId, writeups}) {
  let busy = false, done;
  return async (now = new Date()) => {
    if (!destination || busy) return;
    const local = now.toLocaleTimeString('en-GB', {timeZone:'America/Phoenix',hour:'2-digit',minute:'2-digit'});
    if (local < '07:30') return;
    const end = previousArizonaDate(now);
    if (done === end) return;
    busy = true;
    try {
      const channel = await channelFor(destination);
      if (channel.guildId !== guildId || !/recap/i.test(channel.name) || /approval|review/i.test(channel.name))
        throw Error('Expected an allowlisted KBH recap channel.');
      const marker = prefix + ' ' + end;
      if (!(await history(channel,prefix)).has(marker)) {
        const start = new Date(Date.parse(end+'T00:00:00Z')-6*86400000).toISOString().slice(0,10);
        const rows = await load(start,end);
        const description = tracker(rows,start,end,expertId,writeups);
        if (!description) return; // Retry if the ledger has not populated yet.
        await channel.send({allowedMentions:{parse:[]},nonce:'expert-'+end,enforceNonce:true,
          embeds:[{color:0xff7a1a, description, footer:{text:marker}}]});
      }
      done = end;
    } finally { busy = false; }
  };
}
module.exports = {tracker,dailyTracker};
