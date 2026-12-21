'use strict';

// Read-only Business Discovery. Never write access tokens or provider media URLs
// to reports; the source permalink is the stable reference for later review.
const fs = require('node:fs/promises');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const USERNAME = /^[a-z0-9._]{1,30}$/i;
const NUMERIC_ID = /^\d{5,32}$/;
const CURSOR = /^[a-z0-9_+\/=.-]{1,1000}$/i;
const FIELDS = 'id,media_type,media_product_type,permalink,timestamp,like_count,comments_count,view_count,media_url';
const isCount = n => Number.isSafeInteger(n) && n >= 0;

function parseAccounts(text) {
  const seen = new Set(), valid = [], invalid = [];
  for (const line of text.split(/\r?\n/).map(x => x.trim()).filter(Boolean)) {
    const handle = line.replace(/^@/, '');
    if (!USERNAME.test(handle) || handle.includes('..') || handle.endsWith('.')) { invalid.push(line); continue; }
    if (!seen.has(handle.toLowerCase())) { seen.add(handle.toLowerCase()); valid.push(handle); }
  }
  return {valid, invalid};
}
function sourcePermalink(value) {
  try { const u = new URL(value); return u.protocol === 'https:' && ['instagram.com','www.instagram.com'].includes(u.hostname) && /^\/(reel|p)\/[a-z0-9_-]+\/?$/i.test(u.pathname) ? u.origin + u.pathname : null; }
  catch { return null; }
}
function rankMedia(account, media, observedAt) {
  if (!isCount(account.followers_count) || account.followers_count === 0 || !media || media.media_type !== 'VIDEO' ||
      !isCount(media.view_count) || media.view_count < 150000 || !isCount(media.like_count) || media.like_count < 10000 || !isCount(media.comments_count) || media.comments_count < 1000) return null;
  const permalink = sourcePermalink(media.permalink);
  if (!NUMERIC_ID.test(String(media.id || '')) || !permalink || !Number.isFinite(Date.parse(media.timestamp))) return null;
  return {sourceAccount:account.username, sourceId:String(media.id), permalink, publishedAt:media.timestamp, observedAt,
    followers:account.followers_count, views:media.view_count, likes:media.like_count, comments:media.comments_count,
    interactionsPerFollower:(media.like_count + media.comments_count) / account.followers_count,
    viewsPerFollower:media.view_count / account.followers_count, mediaAvailable:Boolean(media.media_url),
    viewScope:'Meta view_count may include accessible crossposted Facebook views; likes and comments are Instagram counts.'};
}
async function discoverAccount({discover=false,username, accountId, accessToken, version='v27.0', fetchImpl=fetch, maxPages=5, now=new Date()}) {
  if (!USERNAME.test(username) || !NUMERIC_ID.test(accountId) || !/^v\d+\.0$/.test(version) || !accessToken ||
      !Number.isInteger(maxPages) || maxPages < 1 || maxPages > 10) throw new Error('Invalid discovery configuration');
  const candidates = [], seen = new Set();
  const mentions=new Set(); let biography="";
  const examined = {total:0,nonVideo:0,missingViews:0,belowThreshold:0,missingEngagement:0,invalidReference:0};
  let cursor = '', followers, pages = 0, truncated = false;
  while (pages < maxPages) {
    const cursorArg = cursor ? `.after(${cursor})` : '';
    const fields = `business_discovery.username(${username}){${discover?'biography,':''}followers_count,media.limit(50)${cursorArg}{${FIELDS}${discover?',caption':''}}}`;
    const url = new URL(`https://graph.facebook.com/${version}/${accountId}`); url.searchParams.set('fields', fields);
    let response, data;
    try { response = await fetchImpl(url.href, {headers:{Authorization:`Bearer ${accessToken}`},redirect:'error',signal:AbortSignal.timeout(15000)}); data = await response.json(); }
    catch { return {username,status:pages ? 'partial' : 'unavailable',reason:'network_or_invalid_response',pages,candidates,examined}; }
    if (!response.ok || data?.error) {
      const code = Number.isSafeInteger(data?.error?.code) ? data.error.code : null;
      return {username,status:pages ? 'partial' : 'unavailable',reason:'meta_api_error',code,pages,candidates,examined};
    }
    const profile = data?.business_discovery;
    if (!profile || !isCount(profile.followers_count) || !Array.isArray(profile.media?.data)) return {username,status:pages ? 'partial' : 'unavailable',reason:'missing_public_fields',pages,candidates,examined};
    followers = profile.followers_count; pages++;
    if (!followers) return {username,status:'unavailable',reason:'missing_followers',pages,candidates,examined};
    for (const media of profile.media.data) {
      if (discover) {
        biography=profile.biography || '';
        for (const match of String(media.caption||'').matchAll(/@([a-z0-9._]{1,30})/gi))
          mentions.add(match[1].toLowerCase().replace(/\.+$/,''));
      }
      examined.total++;
      if (media.media_type !== 'VIDEO') { examined.nonVideo++; continue; }
      if (!isCount(media.view_count)) { examined.missingViews++; continue; }
      if (media.view_count < 150000) { examined.belowThreshold++; continue; }
      if (!isCount(media.like_count) || !isCount(media.comments_count)) { examined.missingEngagement++; continue; }
      if (media.like_count < 10000 || media.comments_count < 1000) { examined.belowThreshold++; continue; }
      const row = rankMedia({username,followers_count:followers},media,now.toISOString());
      if (!row) { examined.invalidReference++; continue; }
      if (!seen.has(row.sourceId)) {seen.add(row.sourceId); candidates.push(row);}
    }
    const next = profile.media?.paging?.cursors?.after;
    if (!profile.media?.paging?.next || !next) { cursor=''; break; }
    if (!CURSOR.test(next) || next === cursor) return {username,status:'partial',reason:'invalid_pagination',pages,candidates,examined};
    cursor = next;
  }
  if (cursor) truncated = true;
  return {username,...(discover?{mentions:[...mentions],biography}:{}),status:truncated ? 'partial' : 'complete',reason:truncated ? 'page_limit' : null,followers,pages,candidates,examined};
}
async function scanAccounts(options) {
  const parsed = parseAccounts(options.text), accounts=[];
  let stopReason = '';
  for (const username of parsed.valid) {
    if (stopReason) { accounts.push({username,status:'not_scanned',reason:stopReason,pages:0,candidates:[]}); continue; }
    const result=await discoverAccount({...options,username}); accounts.push(result);
    if (result.reason === 'meta_api_error' && [4,17,32,190,613,80004].includes(result.code)) stopReason='meta_auth_or_rate_limit';
  }
  const candidates = accounts.flatMap(a=>a.candidates).sort((a,b)=>b.interactionsPerFollower-a.interactionsPerFollower || b.viewsPerFollower-a.viewsPerFollower || b.views-a.views);
  return {observedAt:(options.now || new Date()).toISOString(), ranking:'(likes + comments) / followers', minimumViews:150000, minimumLikes:10000, minimumComments:1000,
    limitations:'Public metrics may be missing; view_count may combine Instagram and Facebook views. Saved and shared counts are unavailable via Business Discovery.',
    invalidAccounts:parsed.invalid, accounts:accounts.map(({candidates,...rest})=>({...rest,eligibleCount:candidates.length})), candidates};
}
async function main() {
  const token=process.env.INSTAGRAM_DISCOVERY_TOKEN, accountId=process.env.INSTAGRAM_DISCOVERY_ACCOUNT_ID;
  if (!token || !accountId) { console.error('Set INSTAGRAM_DISCOVERY_TOKEN and INSTAGRAM_DISCOVERY_ACCOUNT_ID through a secure environment.'); process.exitCode=2; return; }
  const text=await fs.readFile(path.join(ROOT,'data/instagram/source-accounts.txt'),'utf8');
  const report=await scanAccounts({text,accessToken:token,accountId});
  const output=path.join(ROOT,'outputs','instagram-discovery'); await fs.mkdir(output,{recursive:true,mode:0o700});
  const file=path.join(output,`scan-${new Date().toISOString().replace(/[:.]/g,'-')}.json`);
  await fs.writeFile(file,JSON.stringify(report,null,2),{mode:0o600,flag:'wx'});
  const attempted=report.accounts.filter(account=>account.status!=='not_scanned').length;
  console.log(`Saved ${report.candidates.length} candidates; ${attempted}/${report.accounts.length} accounts attempted. Report: ${file}`);
}
if (require.main === module) main().catch(()=>{console.error('Discovery failed. No credentials or response content were logged.');process.exitCode=1;});
module.exports={parseAccounts,rankMedia,discoverAccount,scanAccounts};
