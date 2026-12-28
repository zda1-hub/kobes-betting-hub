import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const source=await fs.readFile(new URL('./kobes-checkout-worker.js',import.meta.url));
const worker=(await import('data:text/javascript;base64,'+source.toString('base64'))).default;
const actor='1209660006383755265',id='100000000000000001';
const env={COMPANION_MEMBERSHIP_SECRET:'k'.repeat(40),ADMIN_DISCORD_USER_IDS:actor,STRIPE_SECRET_KEY:'test',
  DISCORD_BOT_TOKEN:'test',DISCORD_MEMBER_ROLE_ID:'role',DISCORD_GUILD_ID:'guild',
  SUPABASE_URL:'https://db.invalid',SUPABASE_SECRET_KEY:'test',STRIPE_MONTHLY_PRICE_ID:'price_test'};
async function request(op,values={},secret=env.COMPANION_MEMBERSHIP_SECRET){
  return worker.fetch(new Request('https://test.invalid/ops/companion-membership',{method:'POST',
    headers:{Authorization:'Bearer '+secret},body:JSON.stringify({op,id,actor,...values})}),env);
}
function fixture(t){
  const end=Math.floor(Date.now()/1000)+3600;
  const customer={stripe_customer_id:'cus',current_subscription_id:'sub',discord_user_id:id};
  const sub={stripe_customer_id:'cus',stripe_subscription_id:'sub',status:'active',entitlement_blocked:false,price_id:'price_test',current_period_end:new Date(end*1000).toISOString()};
  const live={id:'sub',customer:'cus',status:'active',metadata:{discord_user_id:id},items:{data:[{price:'price_test',current_period_end:end}]}};
  const roles=[],events=[];
  t.mock.method(global,'fetch',async(url,opts)=>{
    if(url.startsWith('https://api.stripe.com/v1/subscriptions/sub'))return Response.json(live);
    if(url.startsWith('https://discord.com/api/v10/guilds/guild/members/'+id+'/roles/role'))roles.push(opts.method);
    if(url.startsWith('https://db.invalid/rest/v1/membership_events'))events.push(JSON.parse(opts.body));
    if(opts.method==='GET'&&url.includes('/membership_customers?'))return Response.json([customer]);
    if(opts.method==='GET'&&url.includes('/membership_subscriptions?'))return Response.json([sub]);
    if(opts.method==='GET')throw Error('Unexpected request');
    return new Response(null,{status:204});
  });
  return {customer,live,roles,events,sub};
}
test('private checkout access bridge checks webhook status, expiry, price, trial and linked identity',async t=>{
  const {customer,sub,live,roles}=fixture(t);
  assert.equal((await request('check',{},'wrong')).status,401);
  const entitled=async (op='check')=>(await (await request(op)).json()).active;
  assert.equal(await entitled('verify'),true);
  live.status='canceled';assert.equal(await entitled('verify'),false);
  live.status='active';live.metadata.discord_user_id=actor;assert.equal(await entitled('verify'),false);
  for(const [key,value] of Object.entries({status:'past_due',stripe_customer_id:'other',entitlement_blocked:true,
    price_id:'unknown',current_period_end:'2020-01-01',cancel_at:'2020-01-01'})){
    const old=sub[key];sub[key]=value;assert.equal(await entitled(),false,key);sub[key]=old;
  }
  sub.cancel_at_period_end=true;assert.equal(await entitled(),true);
  sub.status='trialing';assert.equal(await entitled(),false);
  sub.trial_end=sub.current_period_end;assert.equal(await entitled(),true);
  customer.current_subscription_id=null;assert.equal(await entitled(),false);
  assert.deepEqual(roles,[]);
});
test('manual correction only reconciles current Stripe and preserves refund blocks',async t=>{
  const {sub,roles,events}=fixture(t);
  assert.equal((await request('repair',{actor:id})).status,403);
  assert.equal((await request('summary',{actor:id})).status,403);
  const summary=await (await request('summary')).json();
  assert.equal(summary.active,1);assert.equal(summary.linked,1);
  assert.equal((await (await request('repair')).json()).active,true);
  sub.entitlement_blocked=true;
  assert.equal((await (await request('repair')).json()).active,false);
  assert.deepEqual(roles,['PUT','DELETE']);
  assert.deepEqual(events.map(x=>x.actor_id),[actor,actor]);
});
