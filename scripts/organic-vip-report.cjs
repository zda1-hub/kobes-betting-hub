'use strict';
// Run in the KBH Render shell: node scripts/organic-vip-report.cjs 28
// Complete Phoenix landing days. Follow these sessions through report time,
// so a later first paid invoice after a free trial belongs to the original visit.
// Never join Search Console terms to visitors. Host referrals are signals only.
const sql = `
WITH cohort_range AS (
  SELECT (date_trunc('day', now() AT TIME ZONE 'America/Phoenix') - make_interval(days=>$1::int))
           AT TIME ZONE 'America/Phoenix' AS since,
         date_trunc('day', now() AT TIME ZONE 'America/Phoenix') AT TIME ZONE 'America/Phoenix' AS until
), visits AS (
  SELECT s.id,s.started_at,split_part(split_part(s.first_path,'?',1),'#',1) AS path,
    lower(s.first_referrer_host) AS host,
    lower(s.first_touch->>'session_source') AS source,
    lower(s.first_touch->>'session_medium') AS medium,
    EXISTS (SELECT FROM jsonb_each_text(s.first_touch) t WHERE t.key IN
      ('gclid','msclkid','twclid','fbclid','utm_source','utm_campaign','utm_medium','referral_identifier')
      AND t.value <> '') AS tagged,
    EXISTS (SELECT FROM analytics_events e WHERE e.session_id=s.id AND e.event_name='join_page_view') AS joined,
    EXISTS (SELECT FROM analytics_events e WHERE e.session_id=s.id AND e.event_name='checkout_started') AS checkout
  FROM analytics_sessions s CROSS JOIN cohort_range w
  WHERE s.started_at >= w.since AND s.started_at < w.until
), first_payment AS (
  SELECT b.stripe_subscription_id,b.stripe_customer_id,min(b.occurred_at) AS paid_at
  FROM membership_billing_events b JOIN stripe_webhook_events w ON w.event_id=b.stripe_event_id
  WHERE b.event_type='invoice_paid' AND b.amount_cents>0 AND lower(b.currency)='usd'
    AND b.stripe_invoice_id IS NOT NULL AND w.livemode AND w.status='PROCESSED' AND w.event_type='invoice.paid'
    AND NOT (b.stripe_customer_id=ANY($2::text[]))
  GROUP BY b.stripe_subscription_id,b.stripe_customer_id
), outcomes AS (
  SELECT a.analytics_session_id,
    bool_or(a.stripe_checkout_session_id IS NOT NULL) AS checkout_created,
    count(p.paid_at)::int AS paid,
    count(p.paid_at) FILTER (WHERE EXISTS (SELECT FROM analytics_events e
      WHERE e.event_name='vip_activated' AND e.stripe_subscription_id=a.stripe_subscription_id
      AND e.stripe_customer_id=a.stripe_customer_id))::int AS activated,
    count(p.paid_at) FILTER (WHERE m.status='active' AND NOT m.entitlement_blocked
      AND a.status='VIP_ACTIVE' AND m.current_period_end>now())::int AS active
  FROM membership_checkout_associations a JOIN visits v ON v.id=a.analytics_session_id
  LEFT JOIN first_payment p ON p.stripe_subscription_id=a.stripe_subscription_id
    AND p.stripe_customer_id=a.stripe_customer_id AND p.paid_at>=a.created_at AND p.paid_at<=now()
  LEFT JOIN membership_subscriptions m ON m.stripe_subscription_id=a.stripe_subscription_id
    AND m.stripe_customer_id=a.stripe_customer_id
  WHERE a.created_at>=v.started_at AND a.created_at<=now()
  GROUP BY a.analytics_session_id
)
SELECT w.since,w.until,now() AS observed_at,(SELECT max(started_at) FROM analytics_sessions) AS last_session,
  (SELECT max(occurred_at) FROM membership_billing_events WHERE event_type='invoice_paid') AS last_invoice,
  v.path,v.host,v.source,v.medium,v.tagged,v.joined,v.checkout,o.checkout_created,o.paid,o.activated,o.active
FROM cohort_range w LEFT JOIN visits v ON true LEFT JOIN outcomes o ON o.analytics_session_id=v.id`;

function engine(r) {
  if (r.tagged || !r.host) return;
  const host=r.host.toLowerCase();
  const found=[
    ['google',/^(?:(?:www|search)\.)?google\.(?:com|[a-z]{2}|(?:co|com)\.[a-z]{2})$/],
    ['bing',/(^|\.)bing\.com$/],['duckduckgo',/(^|\.)duckduckgo\.com$/],
    ['yahoo',/(^|\.)search\.yahoo\.com$/],['brave',/(^|\.)search\.brave\.com$/]
  ].find(([,pattern])=>pattern.test(host))?.[0];
  if (found && (!r.source||r.source===found) && (!r.medium||r.medium===found||r.medium==='organic')) return found;
}
function summarize(rows) {
  const {since,until,observed_at,last_session,last_invoice}=rows[0];
  const pages=new Map();
  let sessions=0,searchSessions=0;
  for(const r of rows) {
    if(r.path===null)continue;
    sessions++;
    const source=engine(r);
    if(!source)continue;
    searchSessions++;
    const path=/^\/(?:(?:guides|education)\/[a-z0-9-]+|[a-z-]+|free-pick\/\d{4}-\d\d-\d\d)?(?:\.html)?\/?$/.test(r.path)
      ? r.path.replace(/\.html$/,'').replace(/^\/index$/,'/') : '[other]';
    const key=source+' '+path;
    const page=pages.get(key)||{source,path,sessions:0,joinSessions:0,checkoutSessions:0,paidSubscriptions:0,paidWithActivation:0,activePaidVip:0};
    page.sessions++;
    if(r.joined)page.joinSessions++;
    if(r.checkout||r.checkout_created)page.checkoutSessions++;
    page.paidSubscriptions+=r.paid||0;
    page.paidWithActivation+=r.activated||0;
    page.activePaidVip+=r.active||0;
    pages.set(key,page);
  }
  return {since,untilExclusive:until,observedAt:observed_at,lastSession:last_session,lastInvoice:last_invoice,
    sessions,searchSessions,coverage:!last_session||+last_session<+until-86400000?'stale session evidence, paid conversions unknown':
      !searchSessions?'no attributable visits, paid conversions unknown':'consented, untagged search referrers only, queries unknown',
    landingPages:[...pages.values()].sort((a,b)=>b.paidSubscriptions-a.paidSubscriptions||b.sessions-a.sessions)};
}
async function run(days,env){
  if(!Number.isInteger(days)||days<1||days>366||!env.DATABASE_URL)throw Error('Run in the KBH environment with a 1 to 366 day window');
  const db=new (require('pg').Client)({connectionString:env.DATABASE_URL,connectionTimeoutMillis:10000});
  try{
    await db.connect();
    await db.query('BEGIN READ ONLY');
    await db.query("SET LOCAL statement_timeout='10s'");
    const exclusions=(env.DASHBOARD_TEST_CUSTOMER_IDS||'').split(/[\s,]+/).filter(Boolean);
    const {rows}=await db.query(sql,[days,exclusions]);
    await db.query('ROLLBACK');
    return summarize(rows);
  }finally{await db.end();}
}
module.exports={summarize,engine,run};
if(require.main===module)run(Number(process.argv[2]||28),process.env)
  .then(report=>console.log(JSON.stringify(report,null,2)))
  .catch(e=>{console.error('Organic report unavailable. Paid conversions unknown.',e.code||'Check environment and day count');process.exitCode=1;});
