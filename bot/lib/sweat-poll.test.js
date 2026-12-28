const test = require('node:test');
const assert = require('node:assert/strict');
const { pollDraft, games, OPENER } = require('./sweat-poll');
const now = Date.parse('2026-12-28T22:00Z');
const event = { id: '1', date: '2026-12-29T00:15Z', status: { type: { name: 'STATUS_SCHEDULED', state: 'pre' } },
  competitions: [{ competitors: ['away', 'home'].map(homeAway => ({ homeAway, team: { displayName: homeAway } })) }] };
test('Phoenix date, confirmed primetime game and playoff filter', () => {
  assert.equal(games('NFL', [event], now).length, 1);
  assert.equal(games('NBA', [event], now).length, 1);
  assert.equal(games('CFP', [event], now).length, 0);
  assert.equal(games('CFP', [{...event,name:'College Football Playoff'}], now).length, 1);
  for (const d of ['2026-12-29T23:45Z','2026-12-28T22:30Z','invalid']) assert.equal(games('NFL', [{...event,date:d}], now).length, 0);
  assert.equal(games('NFL', [event], Date.parse(event.date)).length, 0);
  assert.equal(games('NFL', [{...event,status:{type:{state:'pre',name:'STATUS_POSTPONED'}}}], now).length, 0);
});
test('only one real scheduled matchup is packaged, never published',async()=>{
 const draft=await pollDraft(now,async league=>league==='NBA'?[event]:[]);
 assert.equal(draft.status,'PENDING_APPROVAL');
 assert.deepEqual(draft.poll.answers,[{text:'away'},{text:'home'}]);
 assert.equal(OPENER.split('\n').length,2);
 assert.equal(await pollDraft(now,async()=>[]),undefined);
 await assert.rejects(pollDraft(now,async()=>{throw Error()}),/unavailable/);
});
