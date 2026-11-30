import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DISCORD_INVITE_URL, DISCORD_INVITE_TEXT, withDiscordInvite } from '../config/discord-invite.mjs';

const require = createRequire(import.meta.url);
const commonjs = require('../config/discord-invite.cjs');
const { queue } = require('../pipeline/road-to-truck-schedule.js');

test('Node, Worker, and scheduled template loaders use the same free-server invite', () => {
  assert.equal(commonjs.DISCORD_INVITE_URL, DISCORD_INVITE_URL);
  assert.equal(commonjs.DISCORD_INVITE_TEXT, DISCORD_INVITE_TEXT);
  assert.equal(withDiscordInvite('{{DISCORD_INVITE_URL}}'), DISCORD_INVITE_URL);
  assert.ok(queue.some(item => item.first_reply?.includes(DISCORD_INVITE_URL)));
  assert.ok(queue.every(item => !item.first_reply?.includes('{{DISCORD_INVITE_URL}}')));
});
