'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sourceRows, guildMember } = require('./name-wall-sync');

test('paid spot query includes existing paid VIPs while referral tiers remain launch-only', async () => {
  const queries=[];
  const pool={async query(sql,args){
    queries.push({sql,args});
    return queries.length===1?{rows:[]}:queries.length===2?{rows:[{n:11,legacy_n:11}]}:
      {rows:Array.from({length:11},(_,i)=>({customerId:`cus_${i}`,discordId:null,firstPaidAt:'2026-11-01T00:00:00Z'}))};
  }};
  const start='2026-11-19T01:00:00.000Z';
  const result=await sourceRows(pool,start);
  assert.equal(result.activePaidSpots,11);
  assert.equal(result.legacyPaidSpots,11);
  assert.equal(result.activePaidMembers.length,11);
  assert.deepEqual(result.referrals,[]);
  assert.match(queries[0].sql,/WHERE r\.created_at >= \$1/);
  assert.doesNotMatch(queries[1].sql,/ms\.created_at >= \$1/);
  assert.doesNotMatch(queries[1].sql,/b\.occurred_at >= \$1/);
  assert.deepEqual(queries[1].args,[start]);
  assert.match(queries[2].sql,/membership_customers/);
  assert.match(queries[2].sql,/membership_checkout_associations/);
  assert.match(queries[2].sql,/raw_metadata->>'discord_user_id'/);
  assert.match(queries[2].sql,/MIN\(b\.occurred_at\)/);
  assert.doesNotMatch(queries[1].sql,/cancel_at_period_end=false/);
  assert.doesNotMatch(queries[2].sql,/cancel_at_period_end=false/);
});
test('paid VIP name lookup uses the verified KBH guild when the cron lacks DISCORD_GUILD_ID',async()=>{
  let url;
  const member=await guildMember({DISCORD_TOKEN:'test'},'123456789012345678',async requested=>{
    url=requested;
    return {ok:true,json:async()=>({nick:'VIP display name'})};
  });
  assert.equal(url,'https://discord.com/api/v10/guilds/1215407647155683358/members/123456789012345678');
  assert.equal(member.nick,'VIP display name');
  await assert.rejects(()=>guildMember({DISCORD_TOKEN:'test'},'123456789012345678',
    async()=>({ok:false,status:403})),/lookup failed \(403\)/);
});
test('Discord 429 honors retry-after and stops after two retries',async()=>{
  let calls=0;
  const waits=[];
  const fetchImpl=async()=>{
    calls++;
    return calls<3
      ?{ok:false,status:429,headers:{get:()=>'.01'},json:async()=>({retry_after:.01})}
      :{ok:true,json:async()=>({nick:'VIP'})};
  };
  const member=await guildMember({DISCORD_TOKEN:'test'},'123456789012345678',fetchImpl,ms=>{waits.push(ms);});
  assert.equal(member.nick,'VIP');
  assert.equal(calls,3);
  assert.deepEqual(waits,[1000,1000]);
  calls=0;
  await assert.rejects(()=>guildMember({DISCORD_TOKEN:'test'},'123456789012345678',
    async()=>{calls++;return {ok:false,status:429,headers:{get:()=>'.01'},json:async()=>({})};},
    ()=>{}),/lookup failed \(429\)/);
  assert.equal(calls,3);
});
