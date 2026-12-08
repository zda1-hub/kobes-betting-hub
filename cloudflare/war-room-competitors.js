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
    let stage = 'fetch';
    try {
      let address = new URL(page.url), response;
      const allowedHost = address.hostname.replace(/^www\./, '');
      for (let redirects = 0; redirects < 3; redirects++) {
        response = await fetcher(address.href, {method:'GET', redirect:'manual', signal:AbortSignal.timeout(8000), headers:{accept:'text/html'}});
        if (![301,302,303,307,308].includes(response.status)) break;
        const location = response.headers.get('location');
        if (!location) break;
        const next = new URL(location, address);
        if (next.protocol !== 'https:' || next.hostname.replace(/^www\./, '') !== allowedHost) break;
        address = next;
      }
      if (!response.ok) { unavailable.push(page.name + ' (HTTP ' + response.status + ')'); continue; }
      if (!/^text\/html\b/i.test(response.headers.get('content-type') || '')) { unavailable.push(page.name + ' (not HTML)'); continue; }
      stage = 'read';
      const text = (await readBounded(response)).replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,' ')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi,' ').replace(/<(?:script|style)\b[\s\S]*$/i,' ')
        .replace(/<!--[\s\S]*?(?:-->|$)/g,' ').replace(/<[^>]*>/g,' ');
      const signals = SIGNALS.filter(([,pattern])=>pattern.test(text)).map(([name])=>name);
      observations.push(`${page.name} (${page.url}): ${signals.length ? 'page text in first 256 KB mentions ' + signals.join(', ') : 'no tracked terms found in the first 256 KB'}`);
    } catch (error) {
      const reason = ['TimeoutError','AbortError'].includes(error?.name) ? 'timed out' : stage === 'read' ? 'response read error' : 'network or redirect error';
      unavailable.push(page.name + ' (' + reason + ')');
    }
  }
  if (unavailable.length) observations.push('Owner attention: public page unavailable (' + unavailable.join(', ') + ')');
  observations.push('Public-page sample only; mentions are not verified performance or pricing.');
  return {status:unavailable.length ? 'blocked' : 'completed',summary:observations.join('; ')};
}
