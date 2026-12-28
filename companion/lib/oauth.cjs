const crypto=require('node:crypto');
const random=()=>crypto.randomBytes(32).toString('hex');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const ids=value=>new Set((value||'').split(',').map(x=>x.trim()).filter(Boolean));
const discord='https://discord.com/api/v10';
const scopes='identify guilds.members.read';
function createAuth({db,client,guild,origin,env=process.env}){
  const secure=origin.startsWith('https:');
  const prefix=secure?'__Host-kbh_':'kbh_';
  const get=(r,name)=>String(r.headers.cookie||'').split(/;\s*/).find(v=>v.startsWith(prefix+name+'='))?.split('=')[1]||'';
  const cookie=(name,value,ttl)=>prefix+name+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+ttl+(secure?'; Secure':'');
  const callback=origin+'/auth/callback';
  const admins=ids(env.DISCORD_ADMIN_IDS), vipRoles=ids(env.VIP_ACCESS_ROLE_IDS||'1539063967878619218,1542668360985088070');
  const endpoint=new URL('/ops/companion-membership',env.KBH_CHECKOUT_ORIGIN||'https://kobes-betting-hub-checkout.kobedirwin.workers.dev');
  const configured=endpoint.protocol==='https:'&&String(env.COMPANION_MEMBERSHIP_SECRET||'').length>=32;
  const ready=()=>Boolean(configured&&client.isReady()&&env.DISCORD_CLIENT_ID&&env.DISCORD_CLIENT_SECRET);
  async function memberships(body){
    if(!configured)throw Error('Membership service unavailable');
    const r=await fetch(endpoint.href,{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.COMPANION_MEMBERSHIP_SECRET},
      body:JSON.stringify(body)});
    if(!r.ok)throw Error('Membership verification unavailable');
    return r.json();
  }
  const pending=new Map();
  function entitled(id){
    // Coalesce only concurrent lookups. No time-based positive access cache.
    if(!pending.has(id))pending.set(id,memberships({op:'check',id}).then(x=>x.active===true)
      .catch(()=>false).finally(()=>pending.delete(id)));
    return pending.get(id);
  }
  function begin(res){
    const state=random();
    db.prepare('INSERT INTO oauth_states VALUES (?,?)').run(hash(state),Date.now()+600000);
    const params=new URLSearchParams({client_id:env.DISCORD_CLIENT_ID,scope:scopes,response_type:'code',redirect_uri:callback,state});
    res.writeHead(302,{Location:'https://discord.com/oauth2/authorize?'+params,'Set-Cookie':cookie('state',state,600)}).end();
  }
  async function callbackLogin(url,req,res){
    const state=url.searchParams.get('state'),code=url.searchParams.get('code');
    if(!state||!code||state!==get(req,'state')||
       !db.prepare('DELETE FROM oauth_states WHERE state_hash=? AND expires>?').run(hash(state),Date.now()).changes)
      throw Error('Invalid login');
    async function request(path,options){
      const r=await fetch(discord+path,{...options,signal:AbortSignal.timeout(10000),redirect:'error'});
      if(!r.ok)throw Error('Login failed');
      return r.json();
    }
    const token=await request('/oauth2/token',{method:'POST',body:new URLSearchParams({
      client_id:env.DISCORD_CLIENT_ID,client_secret:env.DISCORD_CLIENT_SECRET,
      grant_type:'authorization_code',code,redirect_uri:callback
    })});
    const headers={Authorization:'Bearer '+token.access_token};
    const [profile,membership]=await Promise.all([request('/users/@me',{headers}),
      request('/users/@me/guilds/'+guild+'/member',{headers})]);
    if(!profile.id||profile.id!==membership.user?.id||!Array.isArray(membership.roles)||membership.pending)
      throw Error('Membership required');
    if(!membership.roles.some(role=>vipRoles.has(role)) ||
        (await memberships({op:'verify',id:profile.id})).active!==true)
      return res.writeHead(303,{Location:'/?login=vip','Set-Cookie':[cookie('state','',0),cookie('session','',0)]}).end();
    // No access or refresh tokens stored. Every protected operation rechecks the server.
    const id=random();
    db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(hash(id),profile.id,Date.now()+86400000);
    res.writeHead(303,{Location:'/', 'Set-Cookie':[cookie('state','',0),cookie('session',id,86400)]}).end();
  }
  function logout(req,res){
    const id=hash(get(req,'session'));
    db.prepare('DELETE FROM push_subscriptions WHERE user_id IN (SELECT user_id FROM sessions WHERE token_hash=?)').run(id);
    db.prepare('DELETE FROM sessions WHERE token_hash=?').run(id);
    res.setHeader('Set-Cookie',cookie('session','',0));
  }
  async function memberFor(id,force=true){
    if(!client.isReady())return null;
    const server=client.guilds.cache.get(guild);
    if(!server)return null;
    const member=await server.members.fetch({user:id,force}).catch(()=>null);
    if(!member||member.pending||member.user.bot)return null;
    const vip=[...vipRoles].some(role=>member.roles.cache.has(role));
    if(!vip||!await entitled(id))return null;
    return {member,user:{id,name:member.user.username,avatar:member.user.displayAvatarURL(),vip,admin:admins.has(id)}};
  }
  async function identity(req,force=true){
    const session=db.prepare('SELECT user_id FROM sessions WHERE token_hash=? AND expires>?')
      .get(hash(get(req,'session')),Date.now());
    return session?memberFor(session.user_id,force):null;
  }
  function prune(){
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
    db.prepare('DELETE FROM oauth_states WHERE expires<=?').run(Date.now());
  }
  return {memberships,ready,begin,callbackLogin,logout,identity,memberFor,prune};
}
module.exports={createAuth,hash};
