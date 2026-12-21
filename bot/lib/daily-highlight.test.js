const test = require('node:test');
const assert = require('node:assert/strict');
const { buildDailyHighlight, payload, heldPayload, parseButton, previousArizonaDate } = require('./daily-highlight');

function row(index, result = 'W', source = 'PropFarmHQ', date = '2026-12-09') {
  return { pick_id: `pick-${index}`, operating_date: date, wager_scope: 'individual',
    source_name: source, selection: `player ${index} over ${index}`, event: `game ${index}`,
    published_at: `${date}T20:00:00Z`, post_reference: `https://discord.com/channels/1/2/${index}`,
    status: 'GRADED', result, result_verified_source: 'Verified final result: https://www.espn.com/boxscore',
    result_verified_at: `${date}T23:00:00Z` };
}

test('previous Arizona day remains correct across UTC and DST changes', () => {
  assert.equal(previousArizonaDate(new Date('2026-12-10T03:00:00Z')), '2026-12-08');
  assert.equal(previousArizonaDate(new Date('2026-07-10T17:00:00Z')), '2026-07-09');
});

test('draft includes only complete verified source records with losses and sample sizes', () => {
  const rows = [...Array.from({ length: 8 }, (_, index) => row(index + 1)), row(9, 'L'), row(10, 'L')];
  const draft = buildDailyHighlight(rows, '2026-12-09');
  assert.equal(draft.status, 'READY');
  assert.match(draft.text, /PropFarmHQ: 8-2 on 10 verified settled plays/);
  assert.match(draft.text, /21\+ \| not a guarantee$/);
  assert.equal(payload(draft).components[0].components.length, 2);
  assert.deepEqual(parseButton(`daily-highlight:approve:2026-12-09:${draft.digest}`),
    { action: 'approve', date: '2026-12-09', digest: draft.digest });
  assert.equal(payload(draft, 'approved').components.length, 0);
});

test('a missing grade, source, duplicate or outside-window row cannot inflate a highlight', () => {
  const rows = Array.from({ length: 10 }, (_, index) => row(index + 1));
  rows.push({ ...rows[0], pick_id: 'copy', post_reference: 'https://discord.com/channels/1/2/99' });
  rows.push(row(11, 'W', 'PropFarmHQ', '2026-11-30'));
  rows[9].result_verified_source = '';
  assert.equal(buildDailyHighlight(rows, '2026-12-09').status, 'NO_VERIFIED_STANDOUT');
  rows[9].result_verified_source = 'Verified final result: https://www.espn.com/boxscore';
  const draft = buildDailyHighlight(rows, '2026-12-09');
  assert.equal(draft.records[0].sample, 10);
});

test('incomplete source and weak source receive no eye-opening announcement', () => {
  const rows = Array.from({ length: 10 }, (_, index) => row(index + 1, index < 6 ? 'W' : 'L'));
  const held = buildDailyHighlight(rows, '2026-12-09');
  assert.equal(held.status, 'NO_VERIFIED_STANDOUT');
  assert.equal(heldPayload(held).components.length, 0);
  assert.match(heldPayload(held).embeds[0].footer.text, /2026-12-09 held$/);
  rows[0].result = 'PENDING';
  assert.equal(buildDailyHighlight(rows, '2026-12-09').status, 'NO_VERIFIED_STANDOUT');
});

test('only three weekly verified recap drafts offer VIP and bind the dated link to approval', () => {
  const offers = [];
  for (let i = 6; i <= 12; i++) {
    const date = '2026-12-' + String(i).padStart(2, '0');
    const rows = Array.from({length:10}, (_, j) => row(j+1, j < 7 ? 'W' : 'L', 'Example', date));
    const draft = buildDailyHighlight(rows, date);
    if (!draft.text.includes('/join?')) continue;
    offers.push(i);
    assert.ok(draft.text.includes('utm_content=recap_' + date));
    assert.ok(draft.text.includes('7-3'));
    assert.ok(draft.text.includes('$32.99/month'));
    assert.ok(payload(draft).components[0].components[0].custom_id.endsWith(draft.digest));
  }
  assert.deepEqual(offers, [6,8,10]);
});

test('private example only uses recent bot free picks on campaign days', () => {
  const {exampleDraft} = require('./daily-highlight');
  const m = { author:{id:'bot'}, createdTimestamp:100, url:'https://discord.com/channels/1/2/3',
    embeds:[{description:"**Ja'Marr Chase**\n*Bengals*\nover 26.5 longest reception (-118)\n\n- example"}] };
  const run = (date, item=m) => exampleDraft(date,[item],'bot',200);
  for (const date of ['2026-12-20','2026-12-22','2026-12-24']) {
    const d = run(date);
    assert.match(d.text,/Chase over 26.5 longest reception/);
    assert.equal(parseButton(payload(d).components[0].components[0].custom_id).digest,d.digest);
    assert.doesNotMatch(d.text,/verified|wins|-118/);
  }
  for (const patch of [{author:{id:'human'}},{embeds:[]},{createdTimestamp:-2*86400000}])
    assert.equal(run('2026-12-20',{...m,...patch}),null);
  for (const day of ['2026-12-21','2027-01-31']) assert.equal(run(day),null);
});
