const { createHash } = require('node:crypto');
const { assertFreePickEligible, publicPickTerms, sourceEvidence, visiblePlays } = require('./source-review');
const { auditedFetch } = require('../../pipeline/api-client');

const MAX_X_POST_LENGTH = 280;
const MAX_X_EVIDENCE_POINTS = 3;
const X_FOOTER_LEGAL = '21+ where permitted. Bet responsibly.';
const { DISCORD_INVITE_URL: FREE_DISCORD_INVITE } = require('../../config/discord-invite.cjs');
const X_URL_LENGTH = 23;

// X's URL weight is 23. Count other text conservatively: X gives some Unicode
// characters a weight of two, so treating all non-ASCII code points as two
// avoids accepting a post that its composer could reject.
function safeXPostLength(body) {
  const textWeight = text => [...text].reduce((count, character) =>
    count + (character.codePointAt(0) <= 0x7f ? 1 : 2), 0);
  let count = 0;
  let position = 0;
  for (const match of body.matchAll(/https?:\/\/[^\s]+/g)) {
    count += textWeight(body.slice(position, match.index));
    const url = match[0].replace(/[.,!?;:)\]\}]+$/u, '');
    count += url === FREE_DISCORD_INVITE ? X_URL_LENGTH : Math.max(url.length, X_URL_LENGTH);
    count += textWeight(match[0].slice(url.length));
    position = match.index + match[0].length;
  }
  return count + textWeight(body.slice(position));
}

function freePickXFooter() {
  return `Join our free Discord for more approved plays like this: ${FREE_DISCORD_INVITE}\n${X_FOOTER_LEGAL}`;
}

function freePickXPostId(pickId) {
  if (typeof pickId !== 'string' || !pickId.trim()) {
    throw new Error('A Pick ID is required before a free pick can be synced to X.');
  }
  return `free-x-${createHash('sha256').update(pickId).digest('hex').slice(0, 40)}`;
}

function buildFreePickXPost(packet) {
  assertFreePickEligible(packet);
  const plays = visiblePlays(packet);
  // The raw selection can be only "Over 3.5 receptions" while the approved
  // player is stored separately. Use the same named terms as Discord/Story.
  const terms = publicPickTerms(packet).map((term, index) =>
    `${term}${plays[index]?.units ? ` (${plays[index].units})` : ''}`);
  if (!terms.length) throw new Error('The free pick has no publishable terms for X.');

  // Exact approved wager terms are mandatory. Verified evidence is optional
  // and is added only as complete bullets; a claim is never shortened into a
  // potentially misleading fragment just to fit X's character limit.
  const footer = freePickXFooter();
  const fixedSections = [terms.join('\n'), footer];
  let body = fixedSections.join('\n\n');
  if (safeXPostLength(body) > MAX_X_POST_LENGTH) {
    throw new Error(`The approved free-pick post is ${safeXPostLength(body)} weighted characters before evidence; X allows ${MAX_X_POST_LENGTH}.`);
  }

  // Lead with the actual play, then short factual lines like a capper's post.
  // Never clip a claim into a misleading fragment just to make it fit.
  const evidence = sourceEvidence(packet).filter((claim) => claim.length <= 105).slice(0, MAX_X_EVIDENCE_POINTS);
  const acceptedEvidence = [];
  for (const claim of evidence) {
    const candidateEvidence = [...acceptedEvidence, `- ${claim}`];
    const candidate = [terms.join('\n'), candidateEvidence.join('\n'), footer].join('\n\n');
    if (safeXPostLength(candidate) <= MAX_X_POST_LENGTH) acceptedEvidence.push(`- ${claim}`);
  }

  return acceptedEvidence.length
    ? [terms.join('\n'), acceptedEvidence.join('\n'), footer].join('\n\n')
    : body;
}

function freePickXSyncConfig(environment = process.env) {
  if (environment.FREE_PICK_X_SYNC_ENABLED !== 'true') return null;
  const publisherUrl = environment.FREE_PICK_X_PUBLISH_URL?.replace(/\/$/, '');
  const secret = environment.FREE_PICK_X_QUEUE_SECRET;
  if (!publisherUrl || !secret) {
    throw new Error('FREE_PICK_X_SYNC_ENABLED requires FREE_PICK_X_PUBLISH_URL and FREE_PICK_X_QUEUE_SECRET.');
  }
  return { publisherUrl, secret };
}

function shouldRunTextXFallback(siteSync) {
  return siteSync?.xPosted !== true;
}

async function syncApprovedFreePickToX(packet, { fetchImpl = fetch, environment = process.env } = {}) {
  const config = freePickXSyncConfig(environment);
  if (!config) return { status: 'disabled' };

  const response = await auditedFetch(`${config.publisherUrl}/api/queue/x`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${config.secret}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      id: freePickXPostId(packet.pick_id),
      body: buildFreePickXPost(packet),
      scheduledAt: new Date().toISOString(),
      publishNow: true
    })
  }, {
    service: 'cloudflare-worker',
    endpointClass: '/api/queue/x',
    callerComponent: 'bot/lib/free-pick-x',
    triggerType: 'approved_pick_sync',
    workflowId: packet.pick_id,
    pickId: packet.pick_id
  }, fetchImpl);
  const payload = await response.json().catch(() => ({}));
  if (payload.status === 'failed' || payload.status === 'publishing') {
    throw new Error(`X delivery needs review (${payload.status}); do not submit a new post ID.`);
  }
  if (response.status === 201 || response.status === 202 || response.status === 409) {
    return { status: response.status === 409 ? 'already_requested' : payload.status || 'requested', postId: payload.id, xPostId: payload.xPostId || null };
  }
  throw new Error(`X free-pick sync failed (${response.status}): ${payload.error || 'Unknown error'}`);
}

async function readFreePickXReceipt(packet, { fetchImpl = fetch, environment = process.env } = {}) {
  const config = freePickXSyncConfig(environment);
  if (!config) return { status: 'disabled' };
  const response = await auditedFetch(`${config.publisherUrl}/api/queue/x`, {
    headers: { authorization: `Bearer ${config.secret}` }
  }, { service: 'cloudflare-worker', endpointClass: '/api/queue/x', callerComponent: 'bot/lib/free-pick-x', triggerType: 'delivery_receipt', pickId: packet.pick_id }, fetchImpl);
  if (!response.ok) throw new Error(`Cannot verify X delivery receipt (${response.status}).`);
  const payload = await response.json();
  return payload.posts?.find((post) => post.id === freePickXPostId(packet.pick_id)) || { status: 'not_requested' };
}

module.exports = { buildFreePickXPost, safeXPostLength, freePickXPostId, freePickXSyncConfig, shouldRunTextXFallback, syncApprovedFreePickToX, readFreePickXReceipt };
