'use strict';
const { Pool } = require('pg');

const API = '/api/admin/truck/';
const GUILD_ID = '1215407647155683358';
// Zakai confirmed these two current VIP display names for the two unlinked
// public truck slots. Do not write their IDs into Stripe customer records.
const OWNER_CONFIRMED_WALL_IDS = ['1212642497285595200','417333934389592066'];
const WEBSITE_VIP_ROLE_ID = '1539063967878619218';
const valid = env => env.NAME_WALL_ENABLED === 'true';
const base = env => String(env.TRUCK_PUBLISHER_URL || '').replace(/\/$/, '') + API;
async function guildMember(env,id,fetchImpl=fetch,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))) {
  const guildId=env.DISCORD_GUILD_ID || GUILD_ID;
  if (guildId!==GUILD_ID) throw new Error('Truck wall Discord guild ID does not match KBH.');
  for (let attempt=0;attempt<3;attempt++) {
    const response=await fetchImpl(`https://discord.com/api/v10/guilds/${guildId}/members/${id}`,{
      headers:{authorization:`Bot ${env.DISCORD_TOKEN}`}});
    if (response.status===404) return null;
    if (response.ok) return response.json();
    if (response.status!==429 || attempt===2)
      throw new Error(`Truck wall Discord member lookup failed (${response.status}); names not synced.`);
    const body=await response.json().catch(()=>({}));
    const seconds=Number(response.headers?.get('retry-after') || body.retry_after);
    if (!Number.isFinite(seconds) || seconds<0 || seconds>60)
      throw new Error('Truck wall Discord retry delay unavailable or too long; names not synced.');
    await sleep(Math.max(1000,Math.ceil(seconds*1000)+250));
  }
}
async function api(env, action, body, fetchImpl = fetch) {
  const response = await fetchImpl(base(env) + action, { method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${env.ROAD_TO_TRUCK_SECRET}`, ...(body ? { 'content-type':'application/json' } : {}) },
    ...(body ? { body:JSON.stringify(body) } : {}) });
  const data = await response.json();
  if (!response.ok) throw new Error(`Wall ${action}: ${response.status} ${data.error || ''}`);
  return data;
}
async function sourceRows(pool, startedAt) {
  // Both tables are written only after signed Stripe webhooks. Referral tiers
  // still start at activation; the progress bar includes current paid VIPs.
  const referrals = await pool.query(`SELECT r.referred_stripe_customer_id AS "customerId",
      r.referred_subscription_id AS "subscriptionId", r.referrer_discord_user_id AS "referrerId",
      r.created_at AS "createdAt", r.first_paid_at AS "firstPaidAt",r.status_reason AS "statusReason",
      p.contact_email AS "referrerEmail", mc.discord_user_id AS "referredDiscordId",
      wo.recipient AS "referredEmail",
      ms.status, ms.cancel_at_period_end AS "cancelAtPeriodEnd", ms.entitlement_blocked AS "blocked",
      r.status AS "rewardStatus",
      (SELECT MIN(b.occurred_at) FROM membership_billing_events b
        WHERE b.stripe_subscription_id=r.referred_subscription_id AND b.event_type='invoice_paid'
        AND b.amount_cents>0 AND b.stripe_invoice_id<>r.first_paid_invoice_id) AS "secondPaidAt",
      EXISTS(SELECT 1 FROM membership_billing_events b WHERE b.stripe_subscription_id=r.referred_subscription_id
        AND b.event_type IN ('refund','dispute')) AS "refunded"
    FROM referral_rewards r JOIN membership_subscriptions ms
      ON ms.stripe_subscription_id=r.referred_subscription_id
    LEFT JOIN referral_profiles p ON p.discord_user_id=r.referrer_discord_user_id
    LEFT JOIN membership_customers mc ON mc.stripe_customer_id=r.referred_stripe_customer_id
    LEFT JOIN member_welcome_outbox wo ON wo.stripe_subscription_id=r.referred_subscription_id
    WHERE r.created_at >= $1 AND r.referrer_discord_user_id IS NOT NULL
    ORDER BY r.created_at, r.referred_stripe_customer_id LIMIT 2000`,[startedAt]);
  if (referrals.rows.length === 2000) throw new Error('Truck wall referral scan reached its 2000-row limit; pagination is required before syncing further.');
  // A paid subscription scheduled to cancel still has active access until it
  // actually ends; the truck count includes it while Stripe status is active.
  const spots = await pool.query(`SELECT COUNT(DISTINCT ms.stripe_customer_id)::int AS n,
      COUNT(DISTINCT ms.stripe_customer_id) FILTER (WHERE ms.created_at < $1)::int AS legacy_n
    FROM membership_subscriptions ms JOIN membership_billing_events b
      ON b.stripe_subscription_id=ms.stripe_subscription_id AND b.event_type='invoice_paid'
      AND b.amount_cents>0
    WHERE ms.status='active' AND ms.entitlement_blocked=false
      AND NOT EXISTS(SELECT 1 FROM membership_billing_events x WHERE x.stripe_subscription_id=ms.stripe_subscription_id
        AND x.event_type IN ('refund','dispute'))`,[startedAt]);
  // The progress number counts distinct currently active, paid Stripe
  // customers, including those from before the campaign. Fetch those same
  // customers for the card; do not infer names from referral tiers.
  const members = await pool.query(`SELECT ms.stripe_customer_id AS "customerId",
      COALESCE(mc.discord_user_id,
        (SELECT a.discord_user_id FROM membership_checkout_associations a
          WHERE a.stripe_customer_id=ms.stripe_customer_id
            AND a.discord_user_id ~ '^[0-9]{17,20}$'
          ORDER BY a.updated_at DESC LIMIT 1),
        MAX(NULLIF(ms.raw_metadata->>'discord_user_id','')),
        MAX(NULLIF(ms.raw_metadata->>'kbh_discord_user_id',''))) AS "discordId",
      MIN(b.occurred_at) AS "firstPaidAt"
    FROM membership_subscriptions ms JOIN membership_billing_events b
      ON b.stripe_subscription_id=ms.stripe_subscription_id AND b.event_type='invoice_paid'
      AND b.amount_cents>0
    LEFT JOIN membership_customers mc ON mc.stripe_customer_id=ms.stripe_customer_id
    WHERE ms.status='active' AND ms.entitlement_blocked=false
      AND NOT EXISTS(SELECT 1 FROM membership_billing_events x WHERE x.stripe_subscription_id=ms.stripe_subscription_id
        AND x.event_type IN ('refund','dispute'))
    GROUP BY ms.stripe_customer_id,mc.discord_user_id
    ORDER BY MIN(b.occurred_at),ms.stripe_customer_id`,[]);
  if (members.rows.length !== Number(spots.rows[0]?.n || 0)) throw new Error('Paid VIP count changed during wall sync; retry next run.');
  return { referrals:referrals.rows, activePaidSpots:spots.rows[0]?.n || 0,
    legacyPaidSpots:spots.rows[0]?.legacy_n || 0,activePaidMembers:members.rows };
}
async function sync({ env=process.env, database=null, fetchImpl=fetch, discordMember=null }={}) {
  if (!valid(env)) return {status:'disabled',writes:0};
  if (!env.DATABASE_URL && !database) throw new Error('DATABASE_URL required for webhook-backed wall sync');
  const state = await api(env,'state',null,fetchImpl);
  if (!state.startedAt) return {status:'not_activated',writes:0};
  const pool = database || new Pool({connectionString:env.DATABASE_URL,max:1});
  const memberById=id=>discordMember?discordMember(id):guildMember(env,id,fetchImpl);
  try {
    const data = await sourceRows(pool,state.startedAt);
    const recent = new Map();
    const alerts=[];
    const byReferrer=new Map();
    for (const row of data.referrals) {
      const referrerId = row.referrerId;
      let member = recent.get(referrerId);
      if (!member) {
        member = await memberById(referrerId);
        recent.set(referrerId,member || {});
      }
      row.displayName = String(member?.nick || member?.user?.global_name || member?.user?.username || 'Rider')
        .replace(/[<>@\r\n]/g,'').slice(0,20);
      const joinedAt=Date.parse(member?.joined_at || '');
      const eligibleAge=Number.isFinite(joinedAt)&&joinedAt<=Date.parse(row.createdAt)-7*86400000;
      const sameAccount=row.referredDiscordId&&row.referredDiscordId===referrerId;
      const refDomain=String(row.referrerEmail||'').split('@')[1]?.toLowerCase();
      const referredDomain=String(row.referredEmail||'').split('@')[1]?.toLowerCase();
      const generic=new Set(['gmail.com','yahoo.com','outlook.com','hotmail.com','icloud.com','aol.com','proton.me','protonmail.com']);
      const age= row.referredDiscordId&&/^\d{17,20}$/.test(row.referredDiscordId)
        ? Date.parse(row.createdAt)-(Number(BigInt(row.referredDiscordId)>>22n)+1420070400000):Infinity;
      const possible=[];
      if(sameAccount) possible.push('self_referral');
      if (/SHARED_CARD|SAME_CARD|FINGERPRINT/i.test(row.statusReason||'')) possible.push('shared_payment_fingerprint');
      if (refDomain&&refDomain===referredDomain&&!generic.has(refDomain)) possible.push('matching_email_domain');
      if (age<7*86400000) possible.push('new_referred_account');
      const timestamps=byReferrer.get(referrerId)||[];
      timestamps.push(Date.parse(row.createdAt));byReferrer.set(referrerId,timestamps);
      if(timestamps.filter(t=>Date.parse(row.createdAt)-t<=3600000).length>=3) possible.push('rapid_referrals');
      for(const reason of possible) {
        const id=`${reason}:${referrerId}:${row.customerId}`;
        const flag=await api(env,'flag',{id,referrerId,customerId:row.customerId,reason},fetchImpl);
        if(flag.created) alerts.push({referrerId,customerId:row.customerId,reason});
      }
      row.active = row.status === 'active' && !row.cancelAtPeriodEnd && !row.blocked &&
        !['VOID','REVIEW_REQUIRED'].includes(row.rewardStatus) && eligibleAge && !sameAccount;
      row.canceled = !row.active;
      delete row.referrerEmail; // never send contact details to D1
      delete row.referredEmail;delete row.statusReason;
      delete row.referredDiscordId;
      delete row.status; delete row.rewardStatus; delete row.blocked; delete row.cancelAtPeriodEnd;
    }
    for (const row of data.activePaidMembers) {
      const id=String(row.discordId||'');
      if (!/^\d{17,20}$/.test(id)) { row.discordId=null; row.displayName=null; continue; }
      let member=recent.get(id);
      if (!member) {
        member=await memberById(id);
        recent.set(id,member||{});
      }
      row.displayName=String(member?.nick||member?.user?.global_name||member?.user?.username||'')
        .replace(/[<>@\r\n]/g,'').trim().slice(0,20)||null;
    }
    data.ownerConfirmedNames=[];
    for(const id of OWNER_CONFIRMED_WALL_IDS) {
      const member=await memberById(id);
      if(!member?.roles?.includes(WEBSITE_VIP_ROLE_ID)) continue;
      const displayName=String(member.nick||member.user?.global_name||member.user?.username||'')
        .replace(/[<>@\r\n]/g,'').trim().slice(0,20);
      if(displayName) data.ownerConfirmedNames.push({discordId:id,displayName});
    }
    const outcome = await api(env,'sync',data,fetchImpl);
    return {status:'synced',referrals:data.referrals.length,spot:outcome.spot,tierEvents:outcome.tierEvents,alerts};
  } finally { if (!database) await pool.end(); }
}
module.exports={sync,sourceRows,api,valid,guildMember};
