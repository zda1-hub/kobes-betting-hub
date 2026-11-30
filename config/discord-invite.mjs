// Change the single JSON value when the free-server invite changes.
import invite from './discord-invite.json' with { type: 'json' };

export const DISCORD_INVITE_URL = invite.url;
export const DISCORD_INVITE_TEXT = DISCORD_INVITE_URL.replace(/^https?:\/\//, '');
export const DISCORD_INVITE_TOKEN = '{{DISCORD_INVITE_URL}}';
export function withDiscordInvite(text) {
  return String(text).replaceAll(DISCORD_INVITE_TOKEN, DISCORD_INVITE_URL);
}
