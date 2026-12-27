const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { queue, schedule, due, validateItem, forbidden, dayNumber, mstStamp } = require('./road-to-truck-schedule');
const { renderCard, renderDailyCard } = require('./road-to-truck-card');
const { run, paidLeaderboard, enabled, processItem, postDaily, sendX, milestoneItem } = require('./run-road-to-truck');
const { buildDaily, dayFromLaunch, hookForDate, checkWall, withWallNames } = require('./truck-daily');

test('active X templates fit after verified substitution; retired copy cannot pass', () => {
  for (const item of queue.filter(row => row.platform === 'x' && row.recurrence === 'referral_template')) {
    const text=item.text.replace('{X}','200');
    const rendered=validateItem({...item,text}, '26-17');
    assert.ok(rendered.text.length <= 280,item.id);
    assert.ok(rendered.first_reply.length <= 280,item.id);
  }
  for (const item of queue.filter(row => row.platform === 'x' && row.id.startsWith('truck-day-'))) {
    // Earlier static 6 PM copy is retained for history but never scheduled.
    assert.ok(!schedule('2026-11-19',7).some(row=>row.id===item.id));
  }
  for (const item of queue.filter(row => row.platform === 'x' && row.recurrence === 'daily_caption')) {
    const text=item.text.replaceAll('{day}','1').replaceAll('{X}','200').replaceAll('{new_names}','A').replaceAll('{top_ref}','A');
    const rendered=validateItem({...item,text},'26-17');
    assert.ok(rendered.text.length <= 280,item.id);
  }
});
test('compliance blocks risky terms and missing age notice', () => {
  for (const word of ['lock', 'guaranteed', 'profit', 'parlay', 'DraftKings']) assert.ok(forbidden(`21+ ${word}`), word);
  assert.equal(forbidden('free picks available'), 'missing 21+');
  assert.equal(forbidden('21+ | not a guarantee'), null);
});
test('MST times map to UTC without DST and day numbers include Nov 19, Nov 25, Dec 10', () => {
  assert.equal(new Date(mstStamp('2026-11-19', 18)).toISOString(), '2026-11-20T01:00:00.000Z');
  assert.equal(dayNumber('2026-11-19'), 1);
  assert.equal(dayNumber('2026-11-25'), 7);
  assert.equal(dayNumber('2026-12-10'), 22);
});
test('verified free-pick recap is due at 11 AM MST with its card and first reply', async () => {
  const item = schedule('2026-11-20', 1).find(row => row.id === 'truck-free-pick-recap-2026-11-20');
  assert.equal(item.scheduled_at, '2026-11-20T11:00:00-07:00');
  assert.equal(new Date(item.scheduled_at).toISOString(), '2026-11-20T18:00:00.000Z');
  assert.equal(item.image, 'assets/road_to_truck/free-picks-nov-17-18.jpg');
  assert.equal(due([item], new Date('2026-11-20T17:59:59Z')).ready.length, 0);
  assert.equal(due([item], new Date('2026-11-20T18:00:00Z')).ready.length, 1);
  assert.match(item.text, /both got posted and graded/);
  assert.match(item.first_reply, /401910003.*401910013/s);
  validateItem(item, '26-17');
  const card = await fs.readFile(path.join(__dirname, '..', item.image));
  assert.ok(card.length > 10_000);
});
test('scheduled X recap passes the committed card bytes and first reply to the publisher', async () => {
  const item = schedule('2026-11-20', 1).find(row => row.id === 'truck-free-pick-recap-2026-11-20');
  let payload;
  const env = { TRUCK_PUBLISHER_URL: 'https://publisher.test', ROAD_TO_TRUCK_SECRET: 'test',
    DISCORD_TOKEN: 'test', AUDIT_CHANNEL_ID: '123456789012345678' };
  const fetchImpl = async (url, options = {}) => {
    const route = new URL(url).pathname;
    if (route.endsWith('/x')) {
      payload = JSON.parse(options.body);
      return Response.json({ status: 'posted', post_id: '123456789012345679', reply_post_id: '123456789012345680' });
    }
    if (route.endsWith('/channels/123456789012345678'))
      return Response.json({ id: '123456789012345678', guild_id: '1215407647155683358', type: 0,
        permission_overwrites: [{ id: '1215407647155683358', type: 0, deny: String(1 << 10) }] });
    return Response.json({ id: '123456789012345681' });
  };
  const result = await sendX(env, item, '26-17', fetchImpl);
  assert.equal(result.status, 'posted');
  assert.equal(payload.first_reply, item.first_reply);
  assert.deepEqual(Buffer.from(payload.image_base64, 'base64'),
    await fs.readFile(path.join(__dirname, '..', item.image)));
});
test('milestone uses the verified paid VIP names on an attached X card and a valid first reply', async () => {
  const calls=[];let posted=null;
  const env={TRUCK_PUBLISHER_URL:'https://publisher.test',ROAD_TO_TRUCK_SECRET:'test',
    TRUCK_ASSET_URL:'https://assets.test',TRUCK_ASSET_SECRET:'test',DISCORD_TOKEN:'test',
    AUDIT_CHANNEL_ID:'123456789012345678'};
  const item={id:'truck-wall-milestone-10',platform:'x',scheduled_at:new Date().toISOString(),
    text:'spot 10 of 200 on the road to the cybertruck 🛻 every spot = a name on the truck. 21+ | not a guarantee',
    first_reply:'get your link here (21+): https://kobesbettinghub.com/refer\nfree discord: https://discord.gg/GVG54wNR3V'};
  const fetchImpl=async(url,options={})=>{
    const route=new URL(url).pathname,method=options.method||'GET';calls.push(`${method} ${route}`);
    if(route.endsWith('/daily'))return Response.json({spot:10,verifiedAt:new Date().toISOString(),
      wallNames:Array.from({length:10},(_,i)=>`VIP ${i+1}`),topRef:null,topRefCount:0});
    if(route.endsWith('/x')){posted=JSON.parse(options.body);return Response.json({status:'posted',post_id:'123456789012345679',reply_post_id:'123456789012345680'});}
    if(route==='/api/v10/channels/123456789012345678')return Response.json({id:'123456789012345678',guild_id:'1215407647155683358',type:0,
      permission_overwrites:[{id:'1215407647155683358',type:0,deny:'1024'}]});
    return Response.json({id:'123456789012345681'});
  };
  const result=await processItem(env,item,'26-17',{fetchImpl});
  assert.equal(result.status,'posted');
  assert.match(posted.first_reply,/discord\.gg\/GVG54wNR3V/);
  assert.doesNotMatch(posted.first_reply,/\$|\$\{/);
  assert.match(posted.text,/on the wall: VIP 1, VIP 2, .* VIP 10\n\n21\+ \| not a guarantee$/);
  assert.equal((await sharp(Buffer.from(posted.image_base64,'base64')).metadata()).width,1080);
  assert.ok(calls.some(call=>call.startsWith('PUT /assets/road_to_truck/truck-wall-milestone-10-')));
});
test('Tuesday and Friday attach the live roster to X even on quiet days, using a separate allowed asset key',async()=>{
  const assets=(await import('../cloudflare/road-to-truck-assets.js')).default;
  const env={TRUCK_PUBLISHER_URL:'https://publisher.test',ROAD_TO_TRUCK_SECRET:'test',
    TRUCK_ASSET_URL:'https://assets.test',TRUCK_ASSET_SECRET:'test'};
  const wallNames=['Driver','member #2','Brake Check'];
  for(const date of ['2026-12-15','2026-12-18']) {
    const item=schedule(date,1).find(row=>row.sourceId);
    assert.equal(item.scheduled_at,mstStamp(date,12));
    let stored,posted;
    const fetchImpl=async(url,options={})=>{
      const route=new URL(url).pathname;
      if(route.endsWith('/daily')) return Response.json({spot:3,verifiedAt:new Date().toISOString(),
        wallNames,newNames:[],topRef:'Unverified',topRefCount:0});
      if(options.method==='PUT') return assets.fetch(new Request(url,options),{
        ...env,TRUCK_ASSETS:{put:async(key,bytes)=>{stored={key,bytes:Buffer.from(bytes)};}}});
      if(route.endsWith('/x')) {
        posted=JSON.parse(options.body);
        return Response.json({status:'already_handled'});
      }
      throw new Error('Unexpected route '+route);
    };
    const result=await processItem(env,item,'26-17',{fetchImpl});
    assert.equal(result.status,'already_handled');
    assert.equal(stored.key,'assets/road_to_truck/'+date+'.png');
    const expected=await renderDailyCard({day:dayNumber(date),spot:3,wallNames});
    assert.ok(stored.bytes.equals(expected.png));
    assert.ok(Buffer.from(posted.image_base64,'base64').equals(expected.png));
    assert.equal(posted.id,item.id);
    assert.equal(posted.first_reply,item.first_reply);
    assert.match(posted.first_reply,/kobesbettinghub\.com\/refer/);
    assert.match(posted.text,/on the wall: Driver, Brake Check\n\n21\+ \| not a guarantee$/);
    assert.doesNotMatch(posted.text,/member #|https?:|\$|\{X\}/);
    await assert.rejects(()=>sendX(env,item,'26-17',fetchImpl),/Missing verified truck wall image/);
  }
});
test('reject stale, incomplete and unsafe paid rosters and keep hidden or removed names out of hooks',()=>{
  const base={spot:1,wallNames:['member #1'],startedAt:'2026-11-19',verifiedAt:new Date().toISOString()};
  for(const verifiedAt of [undefined,'invalid',new Date(Date.now()-11*60000).toISOString(),
    new Date(Date.now()+2*60000).toISOString()]) assert.throws(()=>checkWall({...base,verifiedAt}),/stale/);
  for(const wallNames of [[],['Extra','Name'],[''],['@tag'],['bad@example.com'],['x.com/link'],['DraftKings'],['123456789012345678']])
    assert.throws(()=>checkWall({...base,wallNames}),/verified paid VIP names/i);
  assert.throws(()=>checkWall({...base,topRef:'private@example.com',topRefCount:2}),/verified paid VIP names/i);
  const hidden=buildDaily({...base,newNames:['member #1','Former name']},'2026-12-12');
  assert.match(hidden.skipReason,/no new public VIP names/);
});
test('caption names stay intact within the weighted limit and the lead is only mentioned once',()=>{
  const input='Pilot joined the wall.\n\n21+ | not a guarantee';
  const names=['Pilot','member #2',...Array.from({length:15},(_,i)=>'界'.repeat(17)+i)];
  const result=withWallNames(input,names,'Pilot');
  assert.equal(result.match(/Pilot/g).length,1);
  assert.doesNotMatch(result,/member #/);
  assert.ok(result.includes(names[2]));
  assert.match(result,/\+\d+ more\n\n21\+ \| not a guarantee$/);
  assert.ok(result.replace(/界/g,'xx').length<=280);
});
test('generated milestone first reply resolves the permanent Discord invite without blocked template syntax',()=>{
  const item=milestoneItem({spot:10,claimed_at:'2026-12-11T22:40:23.097Z'});
  assert.equal(validateItem(item).first_reply.includes('https://discord.gg/GVG54wNR3V'),true);
  assert.doesNotMatch(item.first_reply,/\$|\$\{/);
});
test('daily series extends beyond day seven and recurring referral source does not repeat within 14 days', () => {
  const items = schedule('2026-11-19', 40);
  assert.equal(items.find(item => item.id === 'truck-daily-2026-12-10').scheduled_at, mstStamp('2026-12-10', 10));
  const recurring = items.filter(item => item.sourceId);
  assert.ok(recurring.length >= 8);
  for (let i = 0; i < recurring.length; i++) for (let j = i + 1; j < recurring.length; j++) {
    if (recurring[i].sourceId === recurring[j].sourceId) {
      assert.ok(Date.parse(recurring[j].scheduled_at) - Date.parse(recurring[i].scheduled_at) >= 14 * 86400000);
    }
  }
});
test('kill switch stops everything and due selector refuses older than two hours', async () => {
  assert.equal(enabled({ ROAD_TO_TRUCK_ENABLED: 'false' }), false);
  const scheduled = { ROAD_TO_TRUCK_ENABLED: 'true', ROAD_TO_TRUCK_START_AT: '2026-11-19T19:15:00Z' };
  assert.equal(enabled(scheduled, new Date('2026-11-19T19:14:59Z')), false);
  assert.equal(enabled(scheduled, new Date('2026-11-19T19:15:00Z')), true);
  assert.equal(enabled({ ...scheduled, ROAD_TO_TRUCK_ENABLED: 'false' }, new Date('2026-11-20T17:00:00Z')), false);
  assert.equal(enabled({ ROAD_TO_TRUCK_ENABLED: 'true', ROAD_TO_TRUCK_START_AT: 'invalid' }), false);
  assert.equal((await run({ env: { ROAD_TO_TRUCK_ENABLED: 'false' }, now: new Date('2026-11-19T19:00:00Z') })).status, 'disabled');
  const items = schedule('2026-11-19', 1);
  assert.ok(!items.some(item=>item.daily));
  const friday=schedule('2026-11-20',1);
  const tick=due(friday,new Date('2026-11-20T19:01:00Z'),true);
  assert.ok(tick.expired.some(item=>item.id==='truck-daily-2026-11-20'));
  assert.ok(!tick.ready.some(item=>item.id==='truck-daily-2026-11-20'));
  assert.deepEqual(due(friday,new Date('2026-11-20T17:01:00Z'),false),{ready:[],expired:[]});
});
test('switch on dispatches a due Discord item without any approval step', async () => {
  const calls = [];
  const env = { ROAD_TO_TRUCK_ENABLED: 'true', TRUCK_PUBLISHER_URL: 'https://publisher.test',
    ROAD_TO_TRUCK_SECRET: 'test', TRUCK_ASSET_URL: 'https://assets.test', TRUCK_ASSET_SECRET: 'test',
    DISCORD_TOKEN: 'test', AUDIT_CHANNEL_ID: '123456789012345678' };
  const fetchImpl = async (url, options = {}) => {
    const route = new URL(url).pathname;
    calls.push(`${options.method || 'GET'} ${route}`);
    const json = route.endsWith('/record') ? { record: '26-17' }
      : route.endsWith('/claim') ? { status: 'claimed' }
      : route.endsWith('/complete') ? { status: 'posted' }
      : route === '/api/v10/channels/1276995106779693088'
        ? { id: '1276995106779693088', guild_id: '1215407647155683358', type: 0, name: '💬・community-chat' }
        : route === '/api/v10/channels/123456789012345678'
          ? { id: '123456789012345678', guild_id: '1215407647155683358', type: 0,
            permission_overwrites: [{ id: '1215407647155683358', type: 0, deny: String(1 << 10) }] }
          : { id: '123456789012345679' };
    return new Response(JSON.stringify(json), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const result = await processItem(env,queue.find(row=>row.id==='truck-discord-pin'),'26-17',{fetchImpl});
  assert.equal(result.status,'posted');
  assert.ok(calls.includes('POST /api/v10/channels/1276995106779693088/messages'));
  assert.ok(calls.includes('POST /api/v10/channels/123456789012345678/messages'));
});
test('leaderboard skips a week with zero paid referrals', async () => {
  const item = schedule('2026-11-23', 1).find(row => row.week);
  const result = await paidLeaderboard({}, item, { database: { query: async () => ({ rows: [] }) } });
  assert.equal(result, null);
});
test('card renders with and without photo at 1080x1350 without cropped text', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'kbh-truck-test-'));
  try {
    const noPhoto = await renderCard({ date: '2026-11-19', photoPath: path.join(temp, 'missing.jpg'), outputPath: path.join(temp, 'solid.png') });
    assert.equal(noPhoto.day, 1); assert.equal(noPhoto.hasPhoto, false);
    assert.deepEqual((({ width, height }) => ({ width, height }))(await sharp(noPhoto.png).metadata()), { width: 1080, height: 1350 });
    const fixture = path.join(temp, 'photo.jpg');
    await sharp({ create: { width: 500, height: 800, channels: 3, background: '#727a85' } }).jpeg().toFile(fixture);
    const withPhoto = await renderCard({ date: '2026-12-10', record: '100-100', photoPath: fixture, outputPath: path.join(temp, 'photo.png') });
    assert.equal(withPhoto.day, 22); assert.equal(withPhoto.hasPhoto, true);
    assert.deepEqual((({ width, height }) => ({ width, height }))(await sharp(withPhoto.png).metadata()), { width: 1080, height: 1350 });
    assert.ok(withPhoto.png.length > 20000);
  } finally { await fs.rm(temp, { recursive: true, force: true }); }
});
test('daily card requires the credited real photo and uses the launch day',async()=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'kbh-truck-daily-'));
  try {
    await assert.rejects(()=>renderDailyCard({day:1,spot:0,photoPath:path.join(temp,'missing.jpg')}),/ENOENT/);
    const card=await renderDailyCard({day:2,spot:7,wallNames:['Rider One',...Array.from({length:6},(_,i)=>`member #${i+2}`)],topRef:'Rider One'});
    assert.equal(card.spot,7);
    assert.equal(card.day,2);
    assert.equal(card.visibleNames.length,7);
    assert.equal((await sharp(card.png).metadata()).width,1080);
    const allNames=Array.from({length:11},(_,i)=>`VIP ${i+1}`);
    const fullCard=await renderDailyCard({day:2,spot:11,wallNames:allNames});
    assert.deepEqual(fullCard.visibleNames,allNames);
  } finally { await fs.rm(temp,{recursive:true,force:true}); }
});
test('daily caption skips no-change days and rotates hooks without repeats inside seven days',()=>{
  const base={spot:2,startedAt:'2026-11-18T17:00:00Z',verifiedAt:'2026-11-20T17:00:00Z',
    wallNames:['Rider One','member #2'],newNames:[],topRef:null,topRefCount:0};
  assert.equal(dayFromLaunch(base.startedAt,'2026-11-19'),1);
  assert.equal(dayFromLaunch(base.startedAt,'2026-11-20'),2);
  assert.equal(dayFromLaunch(base.startedAt,'2026-11-21'),3);
  const empty=buildDaily(base,'2026-11-20');
  assert.equal(empty.day,2);
  assert.match(empty.skipReason,/no new paid VIP names/);
  const changed=buildDaily({...base,newNames:['Rider One']},'2026-11-20');
  assert.match(changed.text,/Rider One/);
  assert.match(changed.text,/2 active paid vip spots/);
  assert.ok(changed.text.endsWith('21+ | not a guarantee'));
  assert.doesNotMatch(changed.text,/\$|https?:\/\//);
  const indices=Array.from({length:7},(_,i)=>hookForDate(`2026-11-${String(20+i).padStart(2,'0')}`).index);
  assert.equal(new Set(indices).size,7);
});
test('daily dry run makes no external writes',async()=>{
  const calls=[];
  const fetchImpl=async(url,options={})=>{
    calls.push(options.method||'GET');
    return Response.json({spot:1,startedAt:'2026-11-19T17:00:00Z',verifiedAt:'2026-11-20T17:00:00Z',
      previousSpot:0,wallNames:['Rider One'],newNames:['Rider One'],topRef:null,topRefCount:0});
  };
  const result=await run({env:{TRUCK_PUBLISHER_URL:'https://publisher.test',ROAD_TO_TRUCK_SECRET:'test'},
    now:new Date('2026-11-20T17:00:00Z'),fetchImpl,dryRun:true});
  assert.equal(result.externalWrites,0);
  assert.match(result.output,/Today's preview card \(2026-11-20\)/);
  assert.match(result.output,/Rider One/);
  assert.deepEqual(calls,['GET']);
  assert.ok(result.imagePath);
  await fs.rm(result.imagePath,{force:true});await fs.rm(result.reportPath,{force:true});
});
test('daily path sends one verified image to X and the truck wall and edits the guide',async()=>{
  const calls=[];
  const now=new Date().toISOString();
  const env={TRUCK_PUBLISHER_URL:'https://publisher.test',ROAD_TO_TRUCK_SECRET:'test',
    TRUCK_ASSET_URL:'https://assets.test',TRUCK_ASSET_SECRET:'test',DISCORD_TOKEN:'test',
    AUDIT_CHANNEL_ID:'123456789012345678'};
  const channels=[
    {id:'111111111111111111',name:'🛻 ROAD TO THE TRUCK',type:4},
    {id:'222222222222222222',name:'truck-wall',type:0,parent_id:'111111111111111111'},
    {id:'333333333333333333',name:'how-to-get-on-the-truck',type:0,parent_id:'111111111111111111'},
  ];
  const fetchImpl=async(url,options={})=>{
    const route=new URL(url).pathname,method=options.method||'GET';
    calls.push(`${method} ${route}`);
    const body=route.endsWith('/daily')?{spot:3,previousSpot:3,startedAt:'2026-11-18T17:00:00Z',
      verifiedAt:now,wallNames:['Rider One','member #2','member #3'],newNames:['Rider One'],topRef:'Rider One',topRefCount:1}
      :route.includes('/receipt')&&method==='GET'?{receipt:null}
      :route.includes('/receipt')?{claimed:true}
      :route==='/api/v10/guilds/1215407647155683358/channels'?channels
      :route==='/api/v10/channels/333333333333333333/pins'?[{id:'444444444444444444',author:{id:'555555555555555555'},embeds:[{footer:{text:'KBH truck wall explainer • managed by Kobe Bot'}}]}]
      :route==='/api/v10/users/@me'?{id:'555555555555555555'}
      :route==='/api/v10/channels/123456789012345678'?{id:'123456789012345678',guild_id:'1215407647155683358',type:0,
        permission_overwrites:[{id:'1215407647155683358',type:0,deny:'1024'}]}
      :route.endsWith('/claim')?{status:'claimed'}
      :route.endsWith('/complete')?{status:'posted'}
      :route.endsWith('/x')?{status:'posted',post_id:'666666666666666666',reply_post_id:'777777777777777777'}
      :{id:'888888888888888888'};
    return Response.json(body);
  };
  const result=await postDaily(env,{scheduled_at:'2026-11-19T10:00:00-07:00'},fetchImpl);
  assert.equal(result.status,'posted');
  assert.ok(calls.includes('POST /api/admin/road-to-truck/x'));
  assert.ok(calls.includes('POST /api/v10/channels/222222222222222222/messages'));
  assert.ok(calls.includes('PATCH /api/v10/channels/333333333333333333/messages/444444444444444444'));
  assert.ok(calls.includes('PUT /assets/road_to_truck/daily-2026-11-19.png'));
});
test('daily path records a skip and makes no X or Discord post without new names',async()=>{
  const calls=[];
  const env={TRUCK_PUBLISHER_URL:'https://publisher.test',ROAD_TO_TRUCK_SECRET:'test'};
  const fetchImpl=async(url,options={})=>{
    const route=new URL(url).pathname;
    calls.push(`${options.method||'GET'} ${route}`);
    return Response.json(route.endsWith('/daily')
      ?{spot:1,startedAt:'2026-11-18T17:00:00Z',verifiedAt:new Date().toISOString(),
        wallNames:['member #1'],newNames:[],topRef:null,topRefCount:0}
      :route==='/api/v10/guilds/1215407647155683358/channels'?
        [{id:'111111111111111111',name:'🛻 ROAD TO THE TRUCK',type:4},
          {id:'222222222222222222',name:'truck-wall',type:0,parent_id:'111111111111111111'},
          {id:'333333333333333333',name:'how-to-get-on-the-truck',type:0,parent_id:'111111111111111111'}]
      :route.includes('/receipt')&&(!options.method||options.method==='GET')?{receipt:{id:'already_updated'}}
      :{status:'skipped'});
  };
  const result=await postDaily(env,{scheduled_at:'2026-11-24T10:00:00-07:00'},fetchImpl);
  assert.equal(result.status,'skipped_no_new_names');
  assert.equal(calls.filter(call=>call==='POST /api/admin/road-to-truck/skip').length,2);
  assert.ok(!calls.some(call=>call.includes('/messages')||call.endsWith('/x')||call.includes('/assets/')));
});
