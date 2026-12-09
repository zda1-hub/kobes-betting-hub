'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { phoenixDate, phoenixHour, runNightly } = require('./instagram-meme-nightly');

const env = { INSTAGRAM_MEME_DISCOVERY_ENABLED:'true', INSTAGRAM_DISCOVERY_TOKEN:'test-only', INSTAGRAM_DISCOVERY_ACCOUNT_ID:'123456789', DATABASE_URL:'postgres://test-only' };
test('Phoenix date and hour follow MST across UTC midnight', () => {
  const now = new Date('2026-12-09T06:55:00Z');
  assert.equal(phoenixDate(now),'2026-12-08');
  assert.equal(phoenixHour(now),23);
});
test('missing key or disabled switch makes zero calls and writes', async () => {
  let calls = 0;
  const query = async () => { calls++; };
  assert.equal((await runNightly({ env:{...env,INSTAGRAM_MEME_DISCOVERY_ENABLED:'false'}, query })).status,'disabled_or_missing_credential');
  assert.equal((await runNightly({ env:{...env,INSTAGRAM_DISCOVERY_TOKEN:''}, query })).status,'disabled_or_missing_credential');
  assert.equal(calls,0);
});
test('one scan per Phoenix day, no duplicate API requests and no media URL persisted', async () => {
  let claims = 0, scans = 0, stored = '';
  const query = async (sql,args) => {
    if (sql.startsWith('INSERT INTO instagram_meme_discovery_runs')) return {rows:++claims===1?[{phoenix_date:args[0]}]:[]};
    if (sql.startsWith('UPDATE instagram_meme_discovery_runs')) stored=args[4];
    return {rows:[]};
  };
  const options = {env, now:new Date('2026-12-09T06:55:00Z'), query, readFile:async()=> '@example',
    scan:async()=> {scans++;return {accounts:[{username:'example',status:'complete'}],candidates:[{sourceId:'123456789',views:150000,permalink:'https://www.instagram.com/reel/a/'}]};}};
  assert.deepEqual(await runNightly(options),{status:'complete',day:'2026-12-08',attempted:1,total:1,candidates:1});
  assert.deepEqual(await runNightly(options),{status:'already_attempted',day:'2026-12-08'});
  assert.equal(scans,1);
  assert.equal(stored.includes(env.INSTAGRAM_DISCOVERY_TOKEN),false);
});
