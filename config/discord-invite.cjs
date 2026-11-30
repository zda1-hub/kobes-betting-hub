'use strict';

const { url: DISCORD_INVITE_URL } = require('./discord-invite.json');
const DISCORD_INVITE_TEXT = DISCORD_INVITE_URL.replace(/^https?:\/\//, '');
const DISCORD_INVITE_TOKEN = '{{DISCORD_INVITE_URL}}';

function withDiscordInvite(text) {
  return String(text).replaceAll(DISCORD_INVITE_TOKEN, DISCORD_INVITE_URL);
}

module.exports = { DISCORD_INVITE_URL, DISCORD_INVITE_TEXT, DISCORD_INVITE_TOKEN, withDiscordInvite };
