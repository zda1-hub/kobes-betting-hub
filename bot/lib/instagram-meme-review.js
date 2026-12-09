'use strict';

// The card binds the exact video, caption, source and proposed time to the decision.
// This module does not send cards, record decisions or publish anything.
const { createHash } = require('node:crypto');

function memeReviewPayload(draft, disabled = false) {
  if (!draft || !/^\d{5,32}$/.test(String(draft.sourceId || '')) ||
      !/^https:\/\/www\.instagram\.com\/(?:reel|p)\/[A-Za-z0-9_-]+\/?$/.test(draft.permalink || '') ||
      typeof draft.caption !== 'string' || !draft.caption.trim() || draft.caption.length > 2200 ||
      !Buffer.isBuffer(draft.video) || !draft.video.length ||
      !Number.isFinite(Date.parse(draft.scheduledAt))) throw new Error('Incomplete Instagram meme draft');
  const sourceId = String(draft.sourceId);
  const hash = createHash('sha256');
  for (const value of [sourceId, draft.permalink, draft.caption, draft.scheduledAt]) {
    const bytes = Buffer.from(value); hash.update(`${bytes.length}:`); hash.update(bytes);
  }
  hash.update(draft.video);
  const digest = hash.digest('hex').slice(0, 16);
  const marker = `KBH Instagram meme ${sourceId} ${digest}`;
  return {
    content: `Instagram Reel draft for ${draft.scheduledAt}. Review the attached video, caption, and source before deciding.`,
    embeds: [{ title: 'Instagram meme review', description: draft.caption,
      fields: [{ name: 'Source', value: draft.permalink }], footer: { text: marker } }],
    files: [{ attachment: draft.video, name: 'instagram-meme.mp4' }],
    components: [{ type: 1, components: [
      { type: 2, style: 3, label: 'Approve Reel', custom_id: `instagram-meme:approve:${sourceId}:${digest}`, disabled },
      { type: 2, style: 4, label: 'Deny Reel', custom_id: `instagram-meme:reject:${sourceId}:${digest}`, disabled }
    ] }], allowedMentions: { parse: [] }
  };
}
function parseMemeReviewButton(customId) {
  const match = /^instagram-meme:(approve|reject):(\d{5,32}):([a-f0-9]{16})$/.exec(customId || '');
  return match ? { action: match[1], sourceId: match[2], digest: match[3] } : null;
}
module.exports = { memeReviewPayload, parseMemeReviewButton };
