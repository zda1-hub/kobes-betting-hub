// Only the staging site uses this entry point. Same public reads as scripts/preview-site.py.
// Never forward browser headers, query strings, credentials, tracking or signup submissions.
const feeds = new Set(['/preview-api/results', '/preview-api/free-pick/gate', '/preview-api/free-pick/current']);

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/preview-api/')) return env.ASSETS.fetch(request);
    if (request.method !== 'GET') return new Response(null, { status: 405 });
    if (!feeds.has(pathname)) return new Response(null, { status: 404 });
    const upstream = await fetch('https://bettinghub-publisher.kobedirwin.workers.dev' + pathname.replace('/preview-api/', '/api/'), {
      redirect: 'manual', signal: AbortSignal.timeout(8000),
    }).catch(() => null);
    if (!upstream || (upstream.status >= 300 && upstream.status < 400)) return new Response(null, { status: 502 });
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
    if (!upstream.headers.get('Content-Type')?.includes('application/json')) {
      return new Response(null, { status: upstream.ok ? 502 : upstream.status, headers });
    }
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};
