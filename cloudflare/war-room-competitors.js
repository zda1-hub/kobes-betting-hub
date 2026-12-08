// Fixed public pages only; no credentials, tracking identifiers or user data leave KBH.
// A match is an observation about the downloaded page, not a verified business claim.
export const COMPETITOR_PAGES = Object.freeze([
  { name: 'CouchLock Sports', url: 'https://couchlocksports.com/' },
  { name: 'ToTheMoon Picks', url: 'https://tothemoonpicks.com/' },
]);
const SIGNALS = [['Discord', /\bdiscord\b/i], ['VIP', /\bvip\b/i], ['monthly', /\bmonthly\b/i], ['community', /\bcommunity\b/i]];
const LIMIT = 262144;

async function readBounded(response) {
  if (!response.body) return '';
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let length = 0, text = '';
  try {
    while (length < LIMIT) {
      const {value, done} = await reader.read();
      if (done) break;
      const take = value.subarray(0, LIMIT - length);
      length += take.byteLength; text += decoder.decode(take, {stream: true});
      if (take.byteLength < value.byteLength) break;
    }
    return text + decoder.decode();
  } finally { await reader.cancel().catch(() => {}); }
}

export async function reviewCompetitors(fetcher = fetch) {
  const observations = [], unavailable = [];
  for (const page of COMPETITOR_PAGES) {
    try {
      const response = await fetcher(page.url, {method:'GET', redirect:'error', signal:AbortSignal.timeout(8000), headers:{accept:'text/html'}});
      if (!response.ok || !/^text\/html\b/i.test(response.headers.get('content-type') || '')) throw new Error('unavailable');
      const text = (await readBounded(response)).replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,' ')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,' ').replace(/<(?:script|style)\b[\s\S]*$/i,' ')
        .replace(/<!--[\s\S]*?(?:-->|$)/g,' ').replace(/<[^>]*>/g,' ');
      const signals = SIGNALS.filter(([,pattern])=>pattern.test(text)).map(([name])=>name);
      observations.push(`${page.name} (${page.url}): ${signals.length ? 'page text in first 256 KB mentions ' + signals.join(', ') : 'no tracked terms found in the first 256 KB'}`);
    } catch { unavailable.push(page.name); }
  }
  if (unavailable.length) observations.push('Owner attention: public page unavailable (' + unavailable.join(', ') + ')');
  observations.push('Public-page sample only; mentions are not verified performance or pricing.');
  return {status:unavailable.length ? 'blocked' : 'completed',summary:observations.join('; ')};
}
