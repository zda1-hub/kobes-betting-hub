'use strict';

// Retrieve only a video URL Meta returns for the exact selected source.
// Never log or persist provider URLs. Missing URLs are an ordinary hold.
const { createWriteStream } = require('node:fs');
const fs = require('node:fs/promises');
const { pipeline } = require('node:stream/promises');
const { Readable, Transform } = require('node:stream');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const ID = /^\d{5,32}$/;
const USERNAME = /^[a-z0-9._]{1,30}$/i;
const CURSOR = /^[a-z0-9_+\/=.-]{1,1000}$/i;
function safeMediaUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
      /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i.test(u.hostname) ? u : null;
  } catch { return null; }
}
async function findSourceVideo({username, sourceId, accountId, token, fetchImpl=fetch, version='v27.0', maxPages=5}) {
  if (!USERNAME.test(username || '') || !ID.test(String(sourceId || '')) || !ID.test(String(accountId || '')) ||
      !token || !/^v\d+\.0$/.test(version) || !Number.isInteger(maxPages) || maxPages<1 || maxPages>10) throw new Error('Invalid source lookup');
  let cursor='';
  for (let page=0;page<maxPages;page++) {
    const after=cursor?`.after(${cursor})`:'';
    const url=new URL(`https://graph.facebook.com/${version}/${accountId}`);
    url.searchParams.set('fields',`business_discovery.username(${username}){media.limit(50)${after}{id,media_type,media_url}}`);
    let response,data;
    try { response=await fetchImpl(url.href,{headers:{Authorization:`Bearer ${token}`},redirect:'error',signal:AbortSignal.timeout(15000)}); data=await response.json(); }
    catch { return {status:'unavailable',reason:'provider_unreachable'}; }
    if (!response.ok || data?.error) return {status:'unavailable',reason:'provider_error'};
    const media=data?.business_discovery?.media;
    if (!Array.isArray(media?.data)) return {status:'unavailable',reason:'missing_media'};
    const match=media.data.find(x=>String(x.id)===String(sourceId));
    if (match) {
      if (match.media_type!=='VIDEO') return {status:'unavailable',reason:'not_video'};
      const mediaUrl=safeMediaUrl(match.media_url);
      return mediaUrl ? {status:'available',url:mediaUrl.href} : {status:'unavailable',reason:'download_not_available'};
    }
    const next=media.paging?.cursors?.after;
    if (!media.paging?.next || !next) return {status:'unavailable',reason:'source_not_found'};
    if (!CURSOR.test(next) || next===cursor) return {status:'unavailable',reason:'invalid_pagination'};
    cursor=next;
  }
  return {status:'unavailable',reason:'page_limit'};
}
async function downloadSourceVideo({url, destination, fetchImpl=fetch, maxBytes=100*1024*1024}) {
  const safe=safeMediaUrl(url);
  if (!safe || typeof destination!=='string' || !path.isAbsolute(destination) || !Number.isSafeInteger(maxBytes) || maxBytes<1) throw new Error('Invalid video download');
  let response;
  try { response=await fetchImpl(safe.href,{redirect:'error',signal:AbortSignal.timeout(120000)}); }
  catch { throw new Error('Source video download failed'); }
  if (!response.ok || !response.body || !/^video\//i.test(response.headers.get('content-type')||'')) throw new Error('Source video unavailable');
  const length=response.headers.get('content-length');
  if (length && (!/^\d+$/.test(length) || Number(length)>maxBytes)) throw new Error('Source video exceeds size limit');
  const temp=`${destination}.${randomUUID()}.part`; let bytes=0;
  try {
    const limit=new Transform({transform(chunk,encoding,callback){ bytes+=chunk.length; callback(bytes>maxBytes?new Error('Source video exceeds size limit'):null,chunk); }});
    await pipeline(Readable.fromWeb(response.body),limit,createWriteStream(temp,{flags:'wx',mode:0o600}));
    if (!bytes) throw new Error('Source video is empty');
    // A hard link fails if an existing destination already exists.
    await fs.link(temp,destination); await fs.unlink(temp);
    return {bytes};
  } catch (error) { await fs.rm(temp,{force:true}); throw error; }
}
module.exports={safeMediaUrl,findSourceVideo,downloadSourceVideo};
