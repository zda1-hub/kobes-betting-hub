const config = window.__KBH_MEMBERSHIP_CONFIG__;
const query = (selector) => document.querySelector(selector);
const fragment = new URLSearchParams(location.hash.slice(1));
let token = fragment.get('session') || localStorage.getItem('kbh.admin.session') || sessionStorage.getItem('kbh.admin.session') || '';
if (fragment.get('session')) history.replaceState(null, '', location.pathname);
if (token) localStorage.setItem('kbh.admin.session', token);
query('[data-login]').href = config.workerOrigin + '/admin/login';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);

function dateValue(value) {
  if (value === null || value === undefined || value === '') return null;
  const date = new Date(typeof value === 'number' && value < 1e12 ? value * 1000 : value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function azTime(value) {
  const date = dateValue(value);
  if (!date) return 'Time unavailable';
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/Phoenix', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(date);
}

function latest(source) { return source?.status === 'available' ? source.rows?.[0] || null : null; }
function stateFor(value) {
  const state = String(value || '').toLowerCase();
  if (['published', 'posted', 'sent', 'completed'].includes(state)) return ['ok', 'Published'];
  if (['failed', 'held', 'expired', 'needs_attention', 'error'].includes(state)) return ['error', state.replaceAll('_', ' ')];
  if (['approved', 'pending', 'queued', 'publishing', 'scheduled', 'creating_container'].includes(state)) return ['warn', state.replaceAll('_', ' ')];
  return ['unknown', state ? state.replaceAll('_', ' ') : 'No receipt'];
}

function station(key, name, title, subtitle, status, detail, time) {
  return '<article class="station" data-worker="' + escapeHtml(key) + '" data-state="' + escapeHtml(status[0]) + '">' +
    '<div class="worker-scene" aria-hidden="true"><div class="worker-platform"></div><div class="worker-console"><span></span><span></span><span></span></div>' +
    '<div class="worker-bot"><span class="bot-antenna"></span><span class="bot-head"><i></i></span><span class="bot-body"><i></i></span>' +
    '<span class="bot-arm bot-arm-left"></span><span class="bot-arm bot-arm-right"></span><span class="bot-foot bot-foot-left"></span><span class="bot-foot bot-foot-right"></span></div>' +
    '<span class="worker-orb"></span></div><div class="station-copy"><div class="station-top"><div><span class="worker-name">' + escapeHtml(name) +
    '</span><h3>' + escapeHtml(title) + '</h3><small>' + escapeHtml(subtitle) + '</small></div><span class="status-chip">' +
    escapeHtml(status[1]) + '</span></div><p>' + escapeHtml(detail) + '</p><time>' + escapeHtml(time || 'No timestamp') + '</time></div></article>';
}

function stations(data) {
  const activity = data.activity;
  const pick = data.freePick;
  const reel = latest(activity?.reels);
  const review = latest(activity?.resultStories);
  const x = latest(activity?.xPosts);
  const calendar = latest(activity?.calendar);
  const pickStatus = pick ? ['ok', 'Available'] : ['unknown', 'No receipt'];
  const reelStatus = pick?.instagramConnectionStatus === 'expired' ? ['error', 'Token expired'] :
    stateFor(pick?.instagramReelStatus || reel?.state);
  const cells = [
    station('source', 'Scout', 'Free Pick source', 'VERIFIED INPUT', pickStatus,
      pick ? 'Latest Free Pick: ' + (pick.publishedDate || 'date unavailable') : 'No current Free Pick receipt is available.',
      pick?.updatedAt ? azTime(pick.updatedAt) : null),
    station('script', 'Scribe', 'Script desk', 'DRAFT / EDIT', ['unknown', 'Unconnected'],
      'Draft and edit steps do not send telemetry to this room yet.', null),
    station('render', 'Frame', 'Video render', 'REEL ASSET', pick?.reelUrl ? ['ok', 'Asset ready'] : ['unknown', 'No receipt'],
      pick?.reelUrl ? 'A Reel asset exists for the current Free Pick.' : 'No current Reel asset receipt is available.',
      pick?.updatedAt ? azTime(pick.updatedAt) : null),
    station('review', 'Proof', 'Review desk', 'RESULT STORY', stateFor(review?.state),
      review ? 'Latest result story: ' + (review.state || 'state unavailable') + '.' : 'No result-story review receipt is available.',
      review?.createdAt ? azTime(review.createdAt) : null),
    station('x', 'Relay', 'X publishing', 'SOCIAL POST', stateFor(x?.status || pick?.xStatus),
      x ? 'Latest queued X item: ' + (x.status || 'state unavailable') + '.' : 'No X publishing receipt is available.',
      x?.publishedAt || x?.scheduledAt ? azTime(x.publishedAt || x.scheduledAt) : null),
    station('instagram', 'Loop', 'Instagram Reels', 'DELIVERY', reelStatus,
      pick?.instagramConnectionStatus === 'expired' ? 'Instagram connection expired. Reconnect the account before publishing.' :
        reel ? 'Latest Reel delivery: ' + (reel.state || 'state unavailable') + '.' : 'No Reel delivery receipt is available.',
      reel?.publishedAt || reel?.attemptedAt ? azTime(reel.publishedAt || reel.attemptedAt) : null),
  ];
  query('[data-stations]').innerHTML = cells.join('');
  const connection = query('[data-connection]');
  connection.textContent = activity ? 'Live' : 'Offline';
  connection.dataset.state = activity ? 'ready' : 'error';
}

function renderActivity(data) {
  const activity = data.activity;
  const events = [];
  function add(source, label, name, timeKey, statusKey) {
    if (source?.status !== 'available') return;
    for (const row of source.rows || []) {
      const when = row[timeKey] || row.scheduledAt || row.createdAt || row.claimedAt;
      if (!dateValue(when)) continue;
      events.push({ label, name: name(row), state: row[statusKey] || 'unknown', when });
    }
  }
  add(activity?.xPosts, 'X POST', (row) => 'X item ' + String(row.id || '').slice(0, 30), 'publishedAt', 'status');
  add(activity?.reels, 'REEL', (row) => 'Free Pick ' + (row.operatingDate || 'date unavailable'), 'publishedAt', 'state');
  add(activity?.resultStories, 'STORY', (row) => 'Result story ' + String(row.pickId || '').slice(0, 24), 'publishedAt', 'state');
  add(activity?.truck, 'TRUCK', (row) => 'Road to the Truck ' + (row.platform || 'post'), 'postedAt', 'status');
  events.sort((a, b) => dateValue(b.when) - dateValue(a.when));
  query('[data-activity-count]').textContent = events.length ? events.length + ' recent receipts' : 'No receipts';
  query('[data-activity]').innerHTML = events.length ? events.slice(0, 18).map((event) =>
    '<div class="activity-item"><span class="kind">' + escapeHtml(event.label) + '</span><div><strong>' +
    escapeHtml(event.name) + '</strong><small>' + escapeHtml(event.state.replaceAll('_', ' ')) + '</small></div><time>' +
    escapeHtml(azTime(event.when)) + '</time></div>').join('') :
    '<p class="empty">No publisher receipts are available yet. The room will show them as they arrive.</p>';
}

function renderScheduled(data) {
  const source = data.activity?.calendar;
  const now = Date.now();
  const upcoming = source?.status === 'available' ? (source.rows || []).filter((row) => {
    const time = dateValue(row.scheduledAt);
    return time && time.getTime() > now && ['approved', 'scheduled', 'pending'].some((value) =>
      [row.xState, row.igState].includes(value));
  }).sort((a, b) => dateValue(a.scheduledAt) - dateValue(b.scheduledAt)).slice(0, 8) : [];
  query('[data-scheduled]').innerHTML = source?.status !== 'available' ?
    '<p class="empty">Calendar data unavailable.</p>' : upcoming.length ? upcoming.map((row) =>
      '<div class="scheduled-item"><strong>' + escapeHtml(azTime(row.scheduledAt)) + '</strong><small>X: ' +
      escapeHtml(row.xState || 'none') + ' · Instagram: ' + escapeHtml(row.igState || 'none') + '</small></div>').join('') :
      '<p class="empty">No approved upcoming calendar receipts.</p>';
}

function render(data) {
  query('[data-observed]').textContent = azTime(data.observedAt);
  query('[data-login-panel]').hidden = true;
  query('[data-room]').hidden = false;
  query('[data-lower]').hidden = false;
  stations(data);
  renderActivity(data);
  renderScheduled(data);
  query('[data-status]').textContent = data.status === 'available' ? 'Live publisher snapshot loaded.' :
    'Publisher records are unavailable. The room will retry automatically.';
}

let loading = false;
async function load() {
  if (!token || loading) return;
  loading = true;
  try {
    const response = await fetch(config.workerOrigin + '/admin/war-room', {
      headers: { Authorization: 'Bearer ' + token }, cache: 'no-store'
    });
    if (response.status === 401) {
      token = '';
      localStorage.removeItem('kbh.admin.session');
      query('[data-room]').hidden = true;
      query('[data-lower]').hidden = true;
      query('[data-login-panel]').hidden = false;
      throw new Error('Your admin session expired. Sign in again.');
    }
    if (!response.ok) throw new Error('The war room could not load. Try Refresh.');
    render(await response.json());
  } catch (error) {
    query('[data-status]').textContent = error.message;
    const connection = query('[data-connection]');
    connection.dataset.state = 'error';
    connection.textContent = 'Offline';
  } finally { loading = false; }
}

query('[data-refresh]').addEventListener('click', load);
if (!token) query('[data-login-panel]').hidden = false;
else void load();
setInterval(() => { if (!document.hidden) void load(); }, 60_000);
