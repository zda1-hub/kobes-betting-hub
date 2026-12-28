'use strict';

// Fail closed when Discord cannot confirm the member's roles at send time.
async function hasVipAtSend({ interaction, client, guildId, roleIds }) {
  if (!interaction?.user?.id || interaction.guildId !== guildId) return false;
  try {
    const guild = interaction.guild || await client.guilds.fetch(guildId);
    const member = await guild.members.fetch({ user: interaction.user.id, force: true });
    return [...roleIds].some(id => member.roles.cache.has(id));
  } catch (error) {
    console.warn('Trends VIP role refresh failed:', error.message);
    return false;
  }
}

const UPGRADE_COPY = 'want vip writeups and unlimited trend searches? try vip free for 2 days https://kobesbettinghub.com/';

// Only the historical command uses nflverse exclusively. Never exempt a
// current quote or any bulk search from the provider availability checks.
function historicalNflEnabled(command, state) {
  return command === 'trends-nfl' && state?.sports?.nfl === true;
}
module.exports = { hasVipAtSend, UPGRADE_COPY, historicalNflEnabled };
