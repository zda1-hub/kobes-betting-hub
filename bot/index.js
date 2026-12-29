const { DISCORD_INVITE_URL } = require('../config/discord-invite.cjs');
const { emailFreePickGraphic } = require('./lib/free-pick-social-email');
require('dotenv').config();

const fs = require('node:fs/promises');
const path = require('node:path');
const { Client, Events, GatewayIntentBits, Partials, PermissionFlagsBits, REST, Routes, ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const communityTools = require('./lib/community-tools');
const commands = require('./commands');
const truckWall = require('./lib/truck-wall');
const { research: researchNflTrend, formatResearch: formatNflTrend } = require('./trends/nfl-search');
const { research: researchFreeLeagueTrend, toCsv: freeLeagueTrendCsv } = require('./trends/free-leagues');
const { recordSearch: recordTrendSearch } = require('./trends/search-ledger');
const { recordCombo: recordTrendCombo } = require('./trends/combo-ledger');
const { currentMarket: researchCurrentMarket } = require('./trends/current-market');
const { researchFreeMarket, formatFreeMarket } = require('./trends/free-market-research');
const { formatContext: formatNflContext } = require('./trends/nfl-context');
const { scanDaily: scanDailyTrends } = require('./trends/daily-scan');
const { scanNbaAuto } = require('./trends/nba-auto');
const { scanNflAuto } = require('./trends/nfl-auto');
const { runNflTestProof } = require('./trends/nfl-test-proof');
const { refreshPublishedNbaTrends } = require('./trends/nba-refresh');
const { scanCrossSportPopular } = require('./trends/cross-popular-auto');
const { runCollegeCommand } = require('./trends/college-commands');
const { researchNba, formatNbaResearch } = require('./trends/nba-search');
const propFlow = require('./trends/prop-flow');
const bulkPanel = require('./trends/bulk-panel');
const { researchBulk } = require('./trends/bulk-data');
const { MIN_OBSERVED_GAMES } = require('./trends/bulk-report');
const { updateTuesday: updateTeamRanks, ensureChannels: ensureRankChannels } = require('./trends/rank-publisher');
const rankSnapshot = require('./trends/rank-snapshot');
const { prepare: prepareDailyFeed, publish: publishDailyFeed } = require('./trends/daily-feed');
const { hasVipAtSend, UPGRADE_COPY, historicalNflEnabled } = require('./trends/vip-access');
const { dailyPreview, previewCopy } = require('./trends/blind-preview');
const sportsControl = require('./trends/sports-control');
const { nbaResult, nflResult, formatMemberResult } = require('./trends/member-result');
const { researchNbaBoard, formatNbaBoard } = require('./trends/nba-board');
const { researchMultiSportBoard, formatMultiSportBoard } = require('./trends/multi-sport-board');
const { playerProfile, teamProfile, formatPlayerProfile, formatTeamProfile } = require('./trends/nba-profiles');
const { getNbaBuilder, addNbaBuilderLeg, removeNbaBuilderLeg,
  clearNbaBuilder, reviewNbaBuilder, formatNbaBuilder } = require('./trends/nba-builder');
const { researchNbaCombo, formatNbaCombo } = require('./trends/nba-combo-research');
const { buildPickEmbed, listFromEnv } = require('./lib/pick');
const { buildLogRecapEmbeds, isPublishedRow, recapRows } = require('./lib/recap');
const { buildCapperRecap } = require('./lib/capper-recap');
const { MARKER: DAILY_HIGHLIGHT_MARKER, buildDailyHighlight, payload: dailyHighlightPayload,
  heldPayload: dailyHighlightHeldPayload,
  exampleDraft, exampleDay, parseButton: parseDailyHighlightButton, previousArizonaDate } = require('./lib/daily-highlight');
const { createRecapApprovals, recapApprovalGroups } = require('./lib/recap-approvals');
const { reviewWindow } = require('./lib/recap-schedule');
const recapWorkflow = require('../data/recap-workflow.json');
const referralWorkflow = require('../data/referral-workflow.json');
const { REFERRAL_CARD_MARKER, referralCardPayload } = require('./lib/referral-card');
const { COMMUNITY_REFERRAL_ANNOUNCEMENT_MARKER, communityReferralAnnouncementPayload } = require('./lib/referral-announcement');
const { VIP_TRIAL_NOTICE_MARKER, vipTrialNoticePayload } = require('./lib/vip-trial-announcement');
const exclusiveRecapWorkflow = { ...recapWorkflow, writeup: undefined };
const writeupRecapWorkflow = {
  enabled: recapWorkflow.writeup?.enabled === true,
  guild_id: recapWorkflow.guild_id,
  reviewer_user_ids: recapWorkflow.reviewer_user_ids,
  website_vip_role_id: recapWorkflow.website_vip_role_id,
  ...(recapWorkflow.writeup || {})
};
const recapWorkflowConfigs = [exclusiveRecapWorkflow, writeupRecapWorkflow].filter((config) => config.enabled);
const { freePickRecapRows } = require('./lib/free-recap');
const { buildFreePickResults, freeRows, verified } = require('./lib/free-pick-results');
const { approvedSlot } = require('./lib/marketing-calendar');
const { educationDrafts, educationReviewPayload, parseEducationButton, MARKER: CALENDAR_EDUCATION_MARKER } = require('./lib/calendar-education-review');
const { editorialDrafts, editorialReviewPayload, parseEditorialButton, MARKER: CALENDAR_EDITORIAL_MARKER } = require('./lib/calendar-editorial-review');
const { safeXPostLength } = require('./lib/free-pick-x');
const { syncFreePickResultReplies, resultReplyConfig } = require('./lib/free-pick-result-replies');
const { approvalConfig: freeResultApprovalConfig, createFreePickResultApprovals } = require('./lib/free-pick-result-approvals');
const { buildPublicResults } = require('./lib/public-results');
const { writeupChannelIds } = require('./lib/writeup-record');
const { publicResultRows } = require('./lib/public-result-rows');
const { recordEligibility } = require('./lib/record-eligibility');
const { approvalUserIds, arbitrageApprovalUserIds, freePickResultApprovalUserIds } = require('./lib/approval-access');
const { MARKER: COLLECTOR_HEALTH_MARKER, collectorHealthPayload } = require('./lib/collector-health');
const { recoverResultsBacklog, readResultsBacklogCursor } = require('./lib/results-backlog');
const { createGradingFetch, gradePickFromEspn } = require('./lib/espn-grading');
const { buildRecapReview, publicationGradeHold, splitRecapBody } = require('./lib/recap-review');
const { gradeWagerRows, sourcePacketPath } = require('./lib/wager-ledger');
const { planPendingRecapNotice, queuedPendingRecapNotice } = require('./lib/pending-recap-notice');
const { hydrateCanonicalPlayer } = require('./lib/canonical-pick-player');
const { appendOfficialPick, appendOrRetryPermissionFailedPick, makePickId, netUnitsFor, pacificOperatingDate, pickLogPath, readPickLog, resultFor, updateOfficialPick } = require('./lib/pick-log');
const { WELCOME_BUTTON_ID, buildWelcomeInvite, buildWelcomeDm, buildVipWelcome, buildNewMemberDm, vipRoleIds } = require('./lib/welcome');
const { syncFreeRole, refreshPinnedWelcome } = require('./lib/member-welcome');
const { relayMemberDm, relayKobeReply } = require('./lib/member-inbox');
const {
  assertApprovalCopyMatches,
  assertCompleteWriteup,
  assertFreePickEligible,
  assertPublishableExtraction,
  buildSourcePickApprovalEmbed,
  buildSourcePickEmbed,
  expertOnlyButtonsFromMessage,
  independentWriteupPacket,
  isTermsOnlyMode,
  researchHoldLabel,
  reviewButtons,
  sourceEvidence,
  sourceCapperName,
  writeupDescription,
  approvalCopySha256
} = require('./lib/source-review');
const { fillMissingEvidence } = require('./lib/espn-pick-research');
const { preparedFreePick, prepareExclusiveFreePick } = require('./lib/exclusive-free-pick');
const { createFreePickDelivery } = require('./lib/free-pick-delivery');
const { manualFreePickRecord } = require('./lib/manual-free-pick');
const { createInjuryDelivery, injuryConfig } = require('./lib/injury-reports');
const { createTelegramReader } = require('./lib/telegram-reader');
const { createDailyWriteupBoard, manualFootballWriteupRow } = require('./lib/daily-writeup-board');
const { freeOffer } = require('./lib/vip-trial');
const { createFreeWriteupBoard } = require('./lib/free-writeup-board');
const { archivedWriteupSource } = require('./lib/writeup-archive-source');
const { revisePublishedWriteup } = require('./lib/published-writeup-edit');
const { claimMirror, countMirrorClaims, mirrorMarker, readMirror, saveMirror } = require('./lib/writeup-free-mirror');
const { createVipExpertList, previousMstDate } = require('./lib/vip-expert-list');
const { createExpertPulse } = require('./lib/expert-pulse');
const { telegramConfig } = require('./lib/telegram-session');
const { reviewQueuePath } = require('./lib/review-queue-path');
const { consolidatePendingMonitoredApprovals: reconcileMonitoredApprovals } = require('./lib/monitored-approval-reconcile');
const { approvalChannelIdForPacket, exclusiveApprovalChannelId, paidChannelIdForPacket } = require('./lib/approval-routing');
const { isTrendOnlySource } = require('./lib/trend-only-source');
const { isRetrospectivePropsList } = require('./lib/source-intent');
const retiredTrendCardIds = new Set(['20260926-167-X']);
const { datedTimeOverride, nextArizonaDailyStartMs } = require('./lib/daily-window');
const { createDiscordJoinAttribution, parseCampaigns } = require('./lib/discord-join-attribution');
const { arbitrageBookmakers, arbitrageSports, createArbitragePaperMonitor, isUnknownDiscordChannel } = require('./lib/arbitrage-paper-monitor');
const { isSupportedSportPick, upcomingEventStatus } = require('./lib/event-timing');
const { exclusiveSourceIsCurrent, genericCapperHeading } = require('../pipeline/exclusive-text');
const { alreadyPublishedTrend, generateTrendReport, markTrendPublished, reportEmbeds, saveTrendReport } = require('./lib/espn-trends');
const { enrichPacket } = require('../pipeline/enrich-pick');
const { recoverHeldMonitoredXApprovals, runCollector } = require('../pipeline/collect-x');
const { startNightly: startInstagramMemeDiscovery } = require('../pipeline/instagram-meme-nightly');
const { runMemeBatch } = require('../pipeline/instagram-meme-batch');
const { runMemeTopup } = require('../pipeline/instagram-meme-topup');
const { startMemePublisher } = require('../pipeline/instagram-meme-publish');
const { sendMemeReview, decideMemeReview } = require('../pipeline/instagram-meme-reviews');
const { parseMemeReviewButton } = require('./lib/instagram-meme-review');
const { attachDiscordRestAudit, auditedFetch, recordDiscordPreResponseFailure } = require('../pipeline/api-client');
const {
  auditConfigured,
  initializeAuditStore,
  query: auditQuery,
  closeAuditStore,
  recordApprovalAction,
  recordApprovalCardRevision,
  recordApprovalCardMissing,
  recordApprovalCardSuperseded,
  recordGradeAttempt,
  recordPublicationAttempt,
  recordPublicationResult,
  recordRecapRun,
  recordWorkflowEvent,
  readAuditTimeline
} = require('../pipeline/audit-store');

const required = ['DISCORD_TOKEN'];
for (const name of required) {
  if (!process.env[name]) throw new Error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
}

const publisherRoleIds = listFromEnv(process.env.PUBLISHER_ROLE_IDS);
const allowedChannelIds = listFromEnv(process.env.ALLOWED_CHANNEL_IDS);
if (process.env.HOCKEY_PICK_CHANNEL_ID) allowedChannelIds.add(process.env.HOCKEY_PICK_CHANNEL_ID);
if (process.env.BASKETBALL_WRITEUPS_CHANNEL_ID) allowedChannelIds.add(process.env.BASKETBALL_WRITEUPS_CHANNEL_ID);
// Explicit repository-controlled recap route, not an arbitrary slash-command destination.
for (const workflow of recapWorkflowConfigs) {
  allowedChannelIds.add(workflow.review_channel_id);
  allowedChannelIds.add(workflow.destination_channel_id);
}
const defaultChannelId = process.env.PUBLISH_CHANNEL_ID;
const recapChannelId = process.env.RECAP_CHANNEL_ID || defaultChannelId;
const welcomeChannelId = process.env.WELCOME_CHANNEL_ID;
const welcomeRoleId = process.env.WELCOME_ROLE_ID;
const freePickChannelId = process.env.FREE_PICK_CHANNEL_ID;
const freeRecapStatePath = path.join(path.dirname(pickLogPath()), 'free-recap-state.json');
const dailyWriteupsChannelId = process.env.DAILY_WRITEUPS_CHANNEL_ID;
const configuredFreeWriteupsChannelId = process.env.FREE_WRITEUPS_CHANNEL_ID;
const vipExpertListChannelId = process.env.VIP_EXPERT_LIST_CHANNEL_ID;
const useExpertCheatChannels = Boolean(process.env.EXPERT_CHEAT_CHANNEL_ID && process.env.EXPERT_CHEAT_APPROVAL_CHANNEL_ID);
if (Boolean(process.env.EXPERT_CHEAT_CHANNEL_ID) !== Boolean(process.env.EXPERT_CHEAT_APPROVAL_CHANNEL_ID)) {
  console.warn('Expert cheat sheet needs both new channel IDs; continuing in the existing private channels.');
}
const vipExpertPulseChannelId = useExpertCheatChannels ? process.env.EXPERT_CHEAT_CHANNEL_ID : process.env.VIP_EXPERT_PULSE_CHANNEL_ID;
const vipExpertPulseApprovalChannelId = useExpertCheatChannels ? process.env.EXPERT_CHEAT_APPROVAL_CHANNEL_ID : process.env.VIP_EXPERT_PULSE_APPROVAL_CHANNEL_ID;
if (vipExpertListChannelId) allowedChannelIds.add(vipExpertListChannelId);
if (vipExpertPulseChannelId) allowedChannelIds.add(vipExpertPulseChannelId);
if (vipExpertPulseApprovalChannelId) allowedChannelIds.add(vipExpertPulseApprovalChannelId);
if (configuredFreeWriteupsChannelId) allowedChannelIds.add(configuredFreeWriteupsChannelId);
if (dailyWriteupsChannelId) allowedChannelIds.add(dailyWriteupsChannelId);
let manualFootballWriteupRows = [];
let newestFootballWriteupMessageId = null;
let manualFootballHistoryLoaded = false;
let manualFootballArchiveStartId = null;

async function readManualFootballWriteups() {
  const channelId = sportChannelMap.get('football');
  if (!channelId) return [];
  const channel = await approvedTextChannel(channelId);
  const collected = [];
  if (!manualFootballHistoryLoaded) {
    let before;
    for (let page = 0; page < 100; page += 1) {
      const messages = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
      if (!messages.size) break;
      collected.push(...messages.values());
      before = messages.last().id;
      if (messages.size < 100) break;
    }
    manualFootballHistoryLoaded = true;
  } else if (newestFootballWriteupMessageId) {
    const messages = await channel.messages.fetch({ limit: 100, after: newestFootballWriteupMessageId });
    collected.push(...messages.values());
  }
  const chronological = collected.sort((a, b) => a.id.localeCompare(b.id));
  if (!manualFootballArchiveStartId) {
    const anchor = chronological.find((message) => /\b(?:boutte|boute)\b/i.test(message.content || ''));
    if (anchor) manualFootballArchiveStartId = anchor.id;
  }
  for (const message of chronological) {
    if (!newestFootballWriteupMessageId || BigInt(message.id) > BigInt(newestFootballWriteupMessageId)) newestFootballWriteupMessageId = message.id;
    if (manualFootballArchiveStartId && BigInt(message.id) < BigInt(manualFootballArchiveStartId)) continue;
    const row = manualFootballWriteupRow(message, dailyPickOperatingDate);
    if (row && !manualFootballWriteupRows.some((entry) => entry.source_message_id === row.source_message_id)) manualFootballWriteupRows.push(row);
  }
  return manualFootballWriteupRows;
}

async function allWriteupRows() {
  const rows = [...await readPickLog(), ...await readManualFootballWriteups()];
  return Promise.all(rows.map(async (row) => {
    if (row.teaser_source || row.status !== 'PUBLISHED' || !/writeups?/i.test(row.destination || '')) return row;
    const match = String(row.post_reference || '').match(/discord(?:app)?\.com\/channels\/\d+\/(\d+)\/(\d+)/);
    if (!match) return row;
    try {
      const channel = await approvedTextChannel(match[1]);
      const message = await channel.messages.fetch(match[2]);
      return { ...row, teaser_source: [message.content, ...message.embeds.map((embed) => embed.description)].filter(Boolean).join('\n') };
    } catch (error) {
      try {
        const teaser_source = await archivedWriteupSource(reviewQueueRoot, row);
        if (teaser_source) return { ...row, teaser_source };
      } catch (archiveError) { console.warn('Writeup archive unavailable:', row.pick_id, archiveError.code || 'READ_FAILED'); }
      console.warn('Writeup teaser source unavailable:', row.pick_id, error.message);
      return row;
    }
  }));
}

const dailyWriteupBoard = dailyWriteupsChannelId ? createDailyWriteupBoard({
  channelFor: () => approvedTextChannel(dailyWriteupsChannelId),
  rowsFor: allWriteupRows,
  stateFile: path.join(path.dirname(pickLogPath()), 'daily-writeups-board.json'),
  operatingDate: () => dailyPickOperatingDate(new Date())
}) : null;
let freeWriteupBoard = null;
// Every source-only approval now has one member destination: #expert-picks.
// PUBLISH_CHANNEL_ID is the established production expert-picks route; the
// explicit alias allows a future rename without reintroducing alternatives.
const expertPicksChannelId = process.env.EXPERT_PICKS_CHANNEL_ID || defaultChannelId;
const vipExpertList = vipExpertListChannelId ? createVipExpertList({
  sourceChannelFor: () => approvedTextChannel(expertPicksChannelId),
  listChannelFor: () => approvedTextChannel(vipExpertListChannelId),
  stateFile: path.join(path.dirname(pickLogPath()), 'vip-expert-list.json'),
  readRows: readPickLog,
  previousDate: previousMstDate
}) : null;
const expertPulse = vipExpertPulseChannelId && vipExpertPulseApprovalChannelId ? createExpertPulse({
  sourceChannelFor: () => approvedTextChannel(expertPicksChannelId),
  reviewChannelFor: () => approvedTextChannel(vipExpertPulseApprovalChannelId),
  destinationChannelFor: () => approvedTextChannel(vipExpertPulseChannelId),
  destinationVisibility: useExpertCheatChannels ? 'public' : 'private',
  // Reconstruct every exact wager from the immutable review packet and its
  // saved grade. An unexpanded source group must never inherit one result.
  rowsFor: async () => {
    const rows = await readPickLog();
    const byDate = new Map();
    for (const row of rows) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.operating_date || '')) continue;
      if (!byDate.has(row.operating_date)) byDate.set(row.operating_date, []);
      byDate.get(row.operating_date).push(row);
    }
    const results = await Promise.all([...byDate].map(async ([date, dailyRows]) => gradeWagerRows({
      rows: dailyRows, date, root: reviewQueueRoot,
      file: path.join(path.dirname(pickLogPath()), `wager-results-${date}.json`),
      grade: async () => ({ status: 'PENDING', reason: 'Digest never grades results.' })
    })));
    return results.flatMap((result) => result.rows);
  },
  paidChannelIds: () => [expertPicksChannelId, ...sportChannelMap.values(), process.env.HOCKEY_PICK_CHANNEL_ID, process.env.EXCLUSIVES_CHANNEL_ID].filter(Boolean),
  isApprover: ({ userId, ownerId }) => userId === ownerId || pickApproverUserIds.has(userId),
  stateFile: path.join(path.dirname(pickLogPath()), useExpertCheatChannels
    ? `expert-cheat-${vipExpertPulseChannelId}.json` : 'expert-pulse.json'),
  legacyStateFile: useExpertCheatChannels ? path.join(path.dirname(pickLogPath()), 'expert-pulse.json') : null
}) : null;
const refreshExpertPulse = expertPulse ? () => expertPulse.refresh() : null;
if ((vipExpertPulseChannelId || vipExpertPulseApprovalChannelId) && !expertPulse) {
  console.error('VIP expert pulse is held: both private review and private destination channel IDs are required.');
}
const pickApprovalChannelId = process.env.PICK_APPROVAL_CHANNEL_ID;
const socialPostApprovalChannelId = process.env.SOCIAL_POST_APPROVAL_CHANNEL_ID;
const exclusivePickApprovalChannelId = exclusiveApprovalChannelId();
const sourcesPath = path.join(__dirname, '..', 'data', 'twitter-sources.json');
const pickWorkflowPath = path.join(__dirname, '..', 'data', 'pick-workflow.json');
const trendsChannelMap = new Map(
  (process.env.TRENDS_CHANNEL_MAP || '').split(',')
    .map((entry) => entry.trim().split(':'))
    .filter(([league, channelId]) => league && channelId)
    .map(([league, channelId]) => [league.toLowerCase(), channelId])
);
// The same authorized Kobe account can decide every private approval card,
// including picks, trends, expert sheets, and arbitrage, without Render setup.
const pickApproverUserIds = approvalUserIds(process.env.PICK_APPROVER_USER_IDS);
const freePickResultReviewerIds = freePickResultApprovalUserIds();
// The KBH owner explicitly authorized the calendar; this is separate from
// original-pick approval and does not widen the pick approver set.
const calendarApproverIds = new Set(['1209660006383755265', '832944927884312606']);
const calendarEducationDecisionsInFlight = new Set();
const calendarEditorialDecisionsInFlight = new Set();
let dailyHighlightInProgress = false;
let dailyHighlightHeldLogDate = null;
let instagramMemeDiscoveryTimer;

async function submitApprovedCalendar({ slot, xText, bytes, approvedBy, evidence, triggerType }) {
  if (!xText.includes(DISCORD_INVITE_URL) || safeXPostLength(xText) > 280 || xText.length > 280)
    throw new Error('The exact X copy must fit and link directly to the free Discord.');
  const metadata = await require('sharp')(bytes).metadata();
  if (metadata.format !== 'jpeg' || metadata.width !== 1080 || metadata.height !== 1920 || metadata.pages > 1 || bytes.length > 5 * 1024 * 1024)
    throw new Error('The approved Story image must be a single 1080 × 1920 JPEG under 5 MB.');
  const secret = process.env.FREE_PICK_SITE_PUBLISH_SECRET;
  if (!secret) throw new Error('Calendar publisher credential is not configured.');
  const origin = (process.env.FREE_PICK_SITE_PUBLISH_URL || 'https://bettinghub-publisher.kobedirwin.workers.dev').replace(/\/$/, '');
  const form = new FormData();
  form.set('id', slot.id);
  form.set('scheduledAt', slot.scheduledAt);
  form.set('xText', xText);
  form.set('approvedBy', approvedBy);
  form.set('evidence', evidence);
  form.set('image', new Blob([bytes], { type: 'image/jpeg' }), `${slot.id}.jpg`);
  const response = await auditedFetch(`${origin}/api/calendar/approved`, {
    method: 'POST', headers: { authorization: `Bearer ${secret}` }, body: form,
    signal: AbortSignal.timeout(20000)
  }, { service: 'cloudflare-worker', endpointClass: '/api/calendar/approved', callerComponent: 'bot/index', triggerType, workflowId: slot.id });
  const receipt = await response.json().catch(() => ({}));
  if (response.status !== 409 && !response.ok)
    throw new Error(`Calendar queue rejected ${slot.id} (${response.status}): ${receipt.error || 'Unknown error'}`);
  return { status: response.status, receipt };
}

async function calendarReviewMessages(channel, markerPrefix) {
  const found = new Map();
  let before;
  for (let page = 0; page < 5; page += 1) {
    const messages = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!messages.size) break;
    for (const message of messages.values()) {
      if (message.author?.id !== client.user.id) continue;
      const marker = message.embeds?.[0]?.footer?.text;
      if (marker?.startsWith(`${markerPrefix} `) && !found.has(marker)) found.set(marker, message);
    }
    if (messages.size < 100) break;
    before = [...messages.keys()].reduce((oldest, id) => !oldest || BigInt(id) < BigInt(oldest) ? id : oldest, null);
  }
  return found;
}

function activeCalendarButtons(message) {
  return message.components.some(row => row.toJSON().components.some(button => button.type === 2 && !button.disabled));
}

async function retireCalendarButtons(message) {
  if (!activeCalendarButtons(message)) return;
  await message.edit({ components: message.components.map(row => {
    const copy = row.toJSON();
    copy.components = copy.components.map(button => button.type === 2 ? { ...button, disabled: true } : button);
    return copy;
  }), allowedMentions: { parse: [] } });
}

async function legacyCalendarReviewMessages(markerPrefix) {
  if (!pickApprovalChannelId || pickApprovalChannelId === socialPostApprovalChannelId) return new Map();
  const channel = await client.channels.fetch(pickApprovalChannelId);
  if (!channel?.isTextBased() || channel.guildId !== process.env.DISCORD_GUILD_ID)
    throw new Error('Legacy pick approval channel is unavailable for social card migration.');
  return calendarReviewMessages(channel, markerPrefix);
}

async function retireLegacyCalendarCards() {
  for (const prefix of [CALENDAR_EDUCATION_MARKER, CALENDAR_EDITORIAL_MARKER]) {
    const messages = await legacyCalendarReviewMessages(prefix);
    for (const message of messages.values()) await retireCalendarButtons(message);
  }
}

async function prepareCalendarEducationCards() {
  if (!socialPostApprovalChannelId) throw new Error('SOCIAL_POST_APPROVAL_CHANNEL_ID is required for education review cards.');
  if (socialPostApprovalChannelId === pickApprovalChannelId) throw new Error('Social drafts require a separate channel from pick approvals.');
  const channel = await client.channels.fetch(socialPostApprovalChannelId, { force: true });
  if (!channel?.isTextBased() || channel.guildId !== process.env.DISCORD_GUILD_ID || !/approval/i.test(channel.name || ''))
    throw new Error('Education drafts need the configured private social approval channel.');
  const everyone = channel.guild.roles.everyone;
  const websiteVip = channel.guild.roles.cache.get(recapWorkflow.website_vip_role_id);
  if (channel.permissionsFor(everyone)?.has(PermissionFlagsBits.ViewChannel)
    || (websiteVip && channel.permissionsFor(websiteVip)?.has(PermissionFlagsBits.ViewChannel)))
    throw new Error('Education review channel must not be visible to free or VIP members.');
  const permissions = channel.permissionsFor(client.user);
  if (![PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks,
    PermissionFlagsBits.AttachFiles, PermissionFlagsBits.ReadMessageHistory].every(flag => permissions?.has(flag)))
    throw new Error('Kobe Bot needs private education card and image permissions.');
  const drafts = await educationDrafts();
  if (!drafts.length) return { prepared: 0, existing: 0 };
  const markers = await calendarReviewMessages(channel, CALENDAR_EDUCATION_MARKER);
  const legacy = await legacyCalendarReviewMessages(CALENDAR_EDUCATION_MARKER);
  let prepared = 0, existing = 0;
  for (const draft of drafts) {
    if (markers.has(draft.marker) || (legacy.has(draft.marker) && !activeCalendarButtons(legacy.get(draft.marker)))) { existing++; continue; }
    await channel.send(educationReviewPayload(draft));
    prepared++;
  }
  return { prepared, existing, channelId: channel.id, ids: drafts.map(draft => draft.slot.id) };
}

async function prepareCalendarEditorialCards() {
  if (!socialPostApprovalChannelId) throw new Error('SOCIAL_POST_APPROVAL_CHANNEL_ID is required for editorial review cards.');
  if (socialPostApprovalChannelId === pickApprovalChannelId) throw new Error('Social drafts require a separate channel from pick approvals.');
  const channel = await client.channels.fetch(socialPostApprovalChannelId, { force: true });
  if (!channel?.isTextBased() || channel.guildId !== process.env.DISCORD_GUILD_ID || !/approval/i.test(channel.name || ''))
    throw new Error('Editorial drafts need the configured private social approval channel.');
  const everyone = channel.guild.roles.everyone;
  const websiteVip = channel.guild.roles.cache.get(recapWorkflow.website_vip_role_id);
  if (channel.permissionsFor(everyone)?.has(PermissionFlagsBits.ViewChannel)
    || (websiteVip && channel.permissionsFor(websiteVip)?.has(PermissionFlagsBits.ViewChannel)))
    throw new Error('Editorial review channel must not be visible to free or VIP members.');
  const permissions = channel.permissionsFor(client.user);
  if (![PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks,
    PermissionFlagsBits.AttachFiles, PermissionFlagsBits.ReadMessageHistory].every(flag => permissions?.has(flag)))
    throw new Error('Kobe Bot needs private editorial card and image permissions.');
  const drafts = await editorialDrafts();
  if (!drafts.length) return { prepared: 0, existing: 0 };
  const markers = await calendarReviewMessages(channel, CALENDAR_EDITORIAL_MARKER);
  const legacy = await legacyCalendarReviewMessages(CALENDAR_EDITORIAL_MARKER);
  let prepared = 0, existing = 0;
  for (const draft of drafts) {
    if (markers.has(draft.marker) || (legacy.has(draft.marker) && !activeCalendarButtons(legacy.get(draft.marker)))) { existing++; continue; }
    await channel.send(editorialReviewPayload(draft));
    prepared++;
  }
  return { prepared, existing, channelId: channel.id, ids: drafts.map(draft => draft.slot.id) };
}

async function prepareDailyHighlightDraft() {
  if (dailyHighlightInProgress || process.env.DAILY_HIGHLIGHT_DRAFTS_ENABLED === 'false') return;
  const at = process.env.DAILY_HIGHLIGHT_DRAFT_AT || '07:30';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) throw new Error('DAILY_HIGHLIGHT_DRAFT_AT must be HH:MM Arizona time.');
  if (arizonaTimeNow() < at) return;
  dailyHighlightInProgress = true;
  try {
    if (!socialPostApprovalChannelId) throw new Error('SOCIAL_POST_APPROVAL_CHANNEL_ID is required for daily highlight drafts.');
    const channel = await client.channels.fetch(socialPostApprovalChannelId, { force: true });
    if (!channel?.isTextBased() || channel.guildId !== process.env.DISCORD_GUILD_ID || !/approval/i.test(channel.name || ''))
      throw new Error('Daily highlights need the configured private social approval channel.');
    const everyone = channel.guild.roles.everyone;
    const websiteVip = channel.guild.roles.cache.get(recapWorkflow.website_vip_role_id);
    if (channel.permissionsFor(everyone)?.has(PermissionFlagsBits.ViewChannel)
      || (websiteVip && channel.permissionsFor(websiteVip)?.has(PermissionFlagsBits.ViewChannel)))
      throw new Error('Daily highlight review channel must not be visible to members.');
    const permissions = channel.permissionsFor(client.user);
    if (![PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.ReadMessageHistory].every(flag => permissions?.has(flag)))
      throw new Error('Kobe Bot lacks daily highlight draft permissions.');
    const date = previousArizonaDate();
    const markers = await calendarReviewMessages(channel, DAILY_HIGHLIGHT_MARKER);
    if ([...markers.keys()].some(marker => marker.startsWith(`${DAILY_HIGHLIGHT_MARKER} ${date} `))) return;
    const rows = await readPickLog();
    const start = new Date(Date.parse(`${date}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10);
    const windowRows = [];
    for (let day = start; day <= date; day = new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)) {
      const result = await gradeWagerRows({ rows, date: day, root: reviewQueueRoot,
        file: path.join(path.dirname(pickLogPath()), `wager-results-${day}.json`),
        grade: async () => ({ status: 'PENDING', reason: 'Daily highlight only reads existing verified grades.' }) });
      windowRows.push(...result.rows);
    }
    let draft = buildDailyHighlight(windowRows, date);
    if (draft.status === 'NO_VERIFIED_STANDOUT' && exampleDay(date) && freePickChannelId) {
      try {
        const free = await approvedTextChannel(freePickChannelId);
        if (free.guildId === channel.guildId && free.name.includes('free-picks')) {
          const recent = await free.messages.fetch({ limit: 10 });
          draft = exampleDraft(date, recent.values(), client.user.id) || draft;
        }
      } catch { console.warn('Free pick example unavailable. Keeping the highlight hold.'); }
    }
    if (draft.status !== 'READY') {
      if (dailyHighlightHeldLogDate !== date) console.log(`Daily social highlight held for ${date}: ${draft.status}; ${draft.published} published individual plays in the 7-day window.`);
      dailyHighlightHeldLogDate = date;
      const message = await channel.send(dailyHighlightHeldPayload(draft));
      console.log(`Private daily highlight hold receipt sent for ${date}: ${message.url}`);
      return;
    }
    const message = await channel.send(dailyHighlightPayload(draft));
    console.log(`Private daily social highlight draft sent for ${date}: ${message.url}`);
  } finally { dailyHighlightInProgress = false; }
}
const reviewQueueRoot = reviewQueuePath();
const writeupFreeMirrorRoot = path.join(path.dirname(pickLogPath()), 'writeup-free-mirrors');
const trendsInboxQueueUrl = (process.env.TRENDS_INBOX_QUEUE_URL || '').replace(/\/$/, '');
const trendsInboxQueueSecret = process.env.TRENDS_INBOX_QUEUE_SECRET || '';
const recapNotificationQueueUrl = (process.env.RECAP_NOTIFICATION_QUEUE_URL || '').replace(/\/$/, '');
const recapNotificationQueueSecret = (process.env.RECAP_NOTIFICATION_QUEUE_SECRET || '').trim();
const recapNotificationRecipient = (process.env.KOBE_RECAP_EMAIL || process.env.KOBE_APPROVAL_EMAIL || '').trim();
const sportChannelMap = new Map(
  (process.env.SPORT_CHANNEL_MAP || '').split(',')
    .map((entry) => entry.trim().split(':'))
    .filter(([sport, channelId]) => sport && channelId)
    .map(([sport, channelId]) => [sport.toLowerCase(), channelId])
);
if (process.env.BASKETBALL_WRITEUPS_CHANNEL_ID) {
  sportChannelMap.set('basketball', process.env.BASKETBALL_WRITEUPS_CHANNEL_ID);
}
const discordJoinAttributionEnabled = process.env.DISCORD_JOIN_ATTRIBUTION_ENABLED === 'true';
const client = new Client({ intents: [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.GuildMessageReactions,
  GatewayIntentBits.MessageContent,
  GatewayIntentBits.GuildMembers,
  GatewayIntentBits.DirectMessages
], partials: [Partials.Channel, Partials.Message, Partials.Reaction] });
const discordJoinAttribution = discordJoinAttributionEnabled ? createDiscordJoinAttribution({
  campaigns: parseCampaigns(process.env.DISCORD_INVITE_CAMPAIGNS_JSON),
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseKey: process.env.SUPABASE_SECRET_KEY,
  databaseUrl: process.env.DATABASE_URL
}) : null;

async function ensureFreeWriteupsChannel() {
  if (configuredFreeWriteupsChannelId) {
    try {
      return await approvedTextChannel(configuredFreeWriteupsChannelId);
    } catch (error) {
      if (error?.code !== 10003) throw error;
      console.warn(`Configured Free Writeups channel ${configuredFreeWriteupsChannelId} no longer exists; looking for the current channel.`);
    }
  }
  if (!freePickChannelId) throw new Error('FREE_PICK_CHANNEL_ID is required to create the public Free Writeups channel safely.');
  const source = await approvedTextChannel(freePickChannelId);
  const channels = await source.guild.channels.fetch();
  const existing = channels.find((channel) => channel?.isTextBased?.() && channel.name === 'free-writeups');
  if (existing) {
    allowedChannelIds.add(existing.id);
    return existing;
  }
  const created = await source.clone({ name: 'free-writeups', reason: 'Owner requested a separate public writeup-preview channel.' });
  await created.setTopic('Free previews of today’s writeups. Exact plays, lines, odds, and full reasoning remain inside VIP.');
  allowedChannelIds.add(created.id);
  console.log(`Created public Free Writeups channel ${created.id} from the existing Free Pick permissions.`);
  return created;
}
attachDiscordRestAudit(client.rest, {
  callerComponent: 'bot/index',
  triggerType: 'discord_bot'
});
const welcomedMemberIds = new Set();
let xCollectionInProgress = false;
let xMonitorIntervalTimer = null;
let xMonitorStopTimer = null;
let xMonitorDailyTimer = null;
let trendsTimer = null;
let trendsPublicationInProgress = false;
let trendsInboxTimer = null;
let trendsInboxInProgress = false;
let freeRecapTimer = null;
let freeRecapInProgress = false;
let freePickDeliveryTimer = null;
let freePickResultReplyTimer = null;
let freePickResultApprovals = null;
let injuryTimer = null;
let injuryDelivery = null;
let telegramTimer = null;
let telegramStopTimer = null;
let telegramDailyTimer = null;
let telegramReader = null;
let arbitragePaperMonitor = null;

async function ensureArbitrageChannel({ configuredId, name, sourceId, topic, reason }) {
  const source = await approvedTextChannel(sourceId);
  if (configuredId) {
    allowedChannelIds.add(configuredId);
    try {
      const configured = await approvedTextChannel(configuredId);
      if (configured.name !== name) throw new Error(`Configured ${name} channel has an unexpected name.`);
      if (configured.guildId !== source.guildId) throw new Error(`Configured ${name} channel is in the wrong server.`);
      return configured;
    } catch (error) {
      if (!isUnknownDiscordChannel(error)) throw error;
      console.warn(`Configured ${name} channel ${configuredId} no longer exists; checking the current server channel.`);
    }
  }
  const channels = await source.guild.channels.fetch();
  const matches = [...channels.values()].filter(channel => channel?.isTextBased?.() && channel.name === name);
  if (matches.length > 1) throw new Error(`Multiple ${name} channels exist; configure the exact destination ID.`);
  const existing = matches[0];
  if (existing) {
    allowedChannelIds.add(existing.id);
    if (configuredId) console.warn(`Using current ${name} channel ${existing.id}; update the stale Render channel ID.`);
    return approvedTextChannel(existing.id);
  }
  if (configuredId) throw new Error(`Configured ${name} channel is missing and no exact replacement exists.`);
  const created = await source.clone({ name, reason });
  await created.setTopic(topic);
  allowedChannelIds.add(created.id);
  console.log(`Created ${name} channel ${created.id} from ${source.name} permissions.`);
  return created;
}

async function ensureArbitrageChannels() {
  const reviewSourceId = writeupRecapWorkflow.review_channel_id || exclusiveRecapWorkflow.review_channel_id;
  const reviewChannel = await ensureArbitrageChannel({
    configuredId: String(process.env.ARBITRAGE_APPROVAL_CHANNEL_ID || '').trim(),
    name: 'arbitrage-approvals', sourceId: reviewSourceId,
    topic: 'Private arbitrage cards for Kobe review. Every approval rechecks live odds; expired cards never publish.',
    reason: 'Owner requested a separate private arbitrage approval channel.'
  });
  const everyone = reviewChannel.permissionOverwrites.cache.get(reviewChannel.guildId);
  if (!everyone?.deny.has(PermissionFlagsBits.ViewChannel)) throw new Error('Arbitrage approvals must deny @everyone View Channel.');
  const destinationChannel = await ensureArbitrageChannel({
    configuredId: String(process.env.ARBITRAGE_DESTINATION_CHANNEL_ID || '').trim(),
    name: 'arbitrage', sourceId: expertPicksChannelId,
    topic: 'Kobe-approved arbitrage opportunities. Odds move quickly—always confirm both prices before placing either side.',
    reason: 'Owner requested a separate VIP arbitrage channel.'
  });
  const destinationEveryone = destinationChannel.permissionOverwrites.cache.get(destinationChannel.guildId);
  if (!destinationEveryone?.deny.has(PermissionFlagsBits.ViewChannel)) {
    throw new Error('VIP arbitrage destination must deny @everyone View Channel.');
  }
  if (destinationChannel.id === reviewChannel.id) {
    throw new Error('VIP arbitrage destination must be separate from approvals.');
  }
  return { reviewChannel, destinationChannel };
}

async function ensureWriteupRecapReviewChannel() {
  if (!writeupRecapWorkflow.enabled) return;
  const configuredId = writeupRecapWorkflow.review_channel_id;
  try {
    const existing = await approvedTextChannel(configuredId);
    if (existing.name === 'writeup-recap-approvals' && existing.guildId === recapWorkflow.guild_id) return;
    throw new Error('Configured writeup recap review channel has the wrong identity.');
  } catch (error) {
    if (!isUnknownDiscordChannel(error)) throw error;
  }
  const channel = await ensureArbitrageChannel({
    configuredId: '', name: 'writeup-recap-approvals', sourceId: exclusiveRecapWorkflow.review_channel_id,
    topic: 'Private verified writeup recaps. Kobe approves each exact card before member publication.',
    reason: 'Restore the missing private writeup recap review channel.'
  });
  const everyone = channel.permissionOverwrites.cache.get(channel.guildId);
  const vip = channel.permissionOverwrites.cache.get(writeupRecapWorkflow.website_vip_role_id);
  if (!everyone?.deny.has(PermissionFlagsBits.ViewChannel) || vip?.allow.has(PermissionFlagsBits.ViewChannel))
    throw new Error('Writeup recap review channel must remain private.');
  writeupRecapWorkflow.review_channel_id = channel.id;
  allowedChannelIds.add(channel.id);
  console.log(`Writeup recap review channel restored: ${channel.id} (replaced stale ${configuredId}).`);
}

async function startArbitragePaperTest() {
  if (process.env.ARBITRAGE_PAPER_TEST_ENABLED !== 'true') return;
  if (!process.env.ODDS_API_KEY) throw new Error('ODDS_API_KEY is required for the private arbitrage paper test.');
  const { reviewChannel, destinationChannel } = await ensureArbitrageChannels();
  const archiveChannelId = String(process.env.ARBITRAGE_PUBLIC_ARCHIVE_CHANNEL_ID || '').trim();
  if (archiveChannelId) allowedChannelIds.add(archiveChannelId);
  let archiveChannel = null;
  if (archiveChannelId) {
    try {
      archiveChannel = await approvedTextChannel(archiveChannelId);
    } catch (error) {
      if (!isUnknownDiscordChannel(error)) throw error;
      console.warn(`Optional arbitrage archive channel ${archiveChannelId} no longer exists; live scans will continue.`);
    }
  }
  if (archiveChannel && archiveChannel.guildId !== reviewChannel.guildId) throw new Error('Arbitrage archive must be in the same Discord server.');
  if (archiveChannel && archiveChannel.permissionOverwrites.cache.get(archiveChannel.guildId)?.deny.has(PermissionFlagsBits.ViewChannel)) {
    throw new Error('Arbitrage archive must be visible to free members.');
  }
  arbitragePaperMonitor = createArbitragePaperMonitor({
    apiKey: process.env.ODDS_API_KEY,
    reviewChannel,
    destinationChannel,
    archiveChannel,
    stateFile: path.join(path.dirname(pickLogPath()), 'arbitrage-paper-test.json'),
    bankroll: Number(process.env.ARBITRAGE_EXAMPLE_BANKROLL || 1000),
    minimumEdgePercent: Number(process.env.ARBITRAGE_MIN_EDGE_PERCENT || 2),
    bookmakers: arbitrageBookmakers(process.env.ARBITRAGE_BOOKMAKERS),
    sports: arbitrageSports(process.env.ARBITRAGE_SPORTS),
    windows: String(process.env.ARBITRAGE_WINDOWS_ARIZONA || '07:00-18:00').split(',').map(value => value.trim()).filter(Boolean),
    intervalMinutes: Number(process.env.ARBITRAGE_SCAN_INTERVAL_MINUTES || 5),
    memberPostingEnabled: process.env.ARBITRAGE_MEMBER_POSTING_ENABLED === 'true',
    isApprover: ({ userId, ownerId }) => userId === ownerId || arbitrageApprovalUserIds(process.env.PICK_APPROVER_USER_IDS).has(userId)
  });
  console.log('Arbitrage approval access ready:', JSON.stringify({ reviewerIds: [...arbitrageApprovalUserIds(process.env.PICK_APPROVER_USER_IDS)] }));
  const receipt = await arbitragePaperMonitor.start();
  console.log('Arbitrage monitor receipt:', JSON.stringify({ ...receipt, approvalChannelId: reviewChannel.id,
    destinationChannelId: destinationChannel.id, memberPostingEnabled: process.env.ARBITRAGE_MEMBER_POSTING_ENABLED === 'true' }));
}

async function ensureReferralInfoCard() {
  if (!referralWorkflow.enabled) return;
  const channel = await client.channels.fetch(referralWorkflow.channel_id, { force: true });
  if (!channel?.isTextBased() || channel.guildId !== referralWorkflow.guild_id
    || channel.guildId !== process.env.DISCORD_GUILD_ID || !/refer/i.test(channel.name || '')) {
    throw new Error('Unexpected referral information channel.');
  }
  const permissions = channel.permissionsFor(client.user);
  if (![PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory].every((flag) => permissions?.has(flag))) {
    throw new Error('Kobe Bot needs View Channel, Send Messages, Embed Links and Read Message History in the referral channel.');
  }
  const payload = referralCardPayload({ ...referralWorkflow,
    community_enabled: process.env.FREE_MEMBER_REFERRALS_ENABLED === 'true' });
  const messages = await channel.messages.fetch({ limit: 100 });
  const existing = [...messages.values()].find((message) => message.author?.id === client.user.id
    && message.embeds?.[0]?.footer?.text?.startsWith(REFERRAL_CARD_MARKER));
  if (existing) {
    await existing.edit(payload);
    return { status: 'UPDATED', messageId: existing.id };
  }
  const message = await channel.send(payload);
  return { status: 'CREATED', messageId: message.id };
}

async function ensureCommunityReferralAnnouncement() {
  if (process.env.FREE_MEMBER_REFERRALS_ENABLED !== 'true' || !referralWorkflow.announcement_channel_id) return { status: 'DISABLED' };
  // This is a one-time launch notice, not a standing startup broadcast.
  if (Date.now() > Date.parse('2026-10-27T07:00:00Z')) return { status: 'EXPIRED' };
  const channel = await client.channels.fetch(referralWorkflow.announcement_channel_id, { force: true });
  if (!channel?.isTextBased() || channel.guildId !== process.env.DISCORD_GUILD_ID || !/announcement/i.test(channel.name || '')) {
    throw new Error('Unexpected referral announcement channel.');
  }
  const permissions = channel.permissionsFor(client.user);
  if (![PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory].every((flag) => permissions?.has(flag))) {
    throw new Error('Kobe Bot cannot post and verify the referral announcement.');
  }
  const messages = await channel.messages.fetch({ limit: 100 });
  const existing = [...messages.values()].find((message) => message.author?.id === client.user.id
    && message.embeds?.[0]?.footer?.text?.startsWith(COMMUNITY_REFERRAL_ANNOUNCEMENT_MARKER));
  if (existing) return { status: 'EXISTS', messageId: existing.id };
  const payload = communityReferralAnnouncementPayload(referralWorkflow.dashboard_url);
  const sent = await channel.send(payload);
  return { status: 'POSTED', messageId: sent.id };
}

async function ensureVipTrialNotice() {
  // One weekend notice in announcements; do not turn restarts into broadcasts.
  if (Date.now() > Date.parse('2026-11-03T07:00:00Z')) return { status: 'EXPIRED' };
  const channel = await client.channels.fetch(referralWorkflow.announcement_channel_id, { force: true });
  if (!channel?.isTextBased() || channel.guildId !== process.env.DISCORD_GUILD_ID || !/announcement/i.test(channel.name || '')) {
    throw new Error('Unexpected announcement channel.');
  }
  const permissions = channel.permissionsFor(client.user);
  if (![PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks,
    PermissionFlagsBits.ReadMessageHistory].every(flag => permissions?.has(flag))) {
    throw new Error('Kobe Bot cannot post and verify the VIP trial notice.');
  }
  const messages = await channel.messages.fetch({ limit: 100 });
  const existing = [...messages.values()].find(message => message.author?.id === client.user.id
    && message.embeds?.[0]?.footer?.text === VIP_TRIAL_NOTICE_MARKER);
  if (existing) return { status: 'EXISTS', messageId: existing.id };
  const sent = await channel.send(vipTrialNoticePayload());
  return { status: 'POSTED', messageId: sent.id };
}

async function cachedRecapGroups(date, workflow = exclusiveRecapWorkflow) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid recap date.');
  const result = await gradeWagerRows({ rows: await readPickLog(), date, root: reviewQueueRoot,
    file: path.join(path.dirname(pickLogPath()), `wager-results-${date}.json`),
    grade: async () => ({ status: 'PENDING', reason: 'Verified result not yet available.' }) });
  return recapApprovalGroups({ date, rows: result.rows, sourceChannelIds: workflow.source_channel_ids, grouping: workflow.grouping });
}

function recapApprovalEngine(workflow, directory, recapType) {
  return createRecapApprovals({
  root: path.join(path.dirname(pickLogPath()), directory), config: workflow,
  loadGroups: (date) => cachedRecapGroups(date, workflow), paused: pickWorkflowPaused,
  channelFor: async (id, purpose) => {
    if (!allowedChannelIds.has(id)) throw new Error('Recap destination is not allowlisted.');
    const channel = await client.channels.fetch(id, { force: true });
    if (!channel?.isTextBased()) throw new Error('Recap destination is not a text channel.');
    if (channel.guildId !== workflow.guild_id || channel.guildId !== process.env.DISCORD_GUILD_ID) throw new Error('Unexpected recap server.');
    if (purpose === 'review') {
      const everyone = channel.permissionOverwrites.cache.get(channel.guildId);
      const vip = channel.permissionOverwrites.cache.get(workflow.website_vip_role_id);
      if (!everyone?.deny.has(PermissionFlagsBits.ViewChannel) || vip?.allow.has(PermissionFlagsBits.ViewChannel)) {
        throw new Error('Recap review channel must be private before any draft is delivered.');
      }
    }
    const permissions = channel.permissionsFor(client.user);
    if (![PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory].every(flag => permissions?.has(flag))) {
      throw new Error('Kobe Bot needs View Channel, Send Messages, Embed Links and Read Message History in the configured recap channel.');
    }
    return channel;
  },
  audit: (state, status) => recordRecapRun({ operatingDate: state.date, recapType,
    includedPickIds: state.includedPickIds, status, content: state.body,
    providerMessageId: (status === 'PUBLISHED' ? state.publicReceipts : state.reviewReceipts).map(receipt => receipt?.id).filter(Boolean).join(','),
    details: { capper: state.name, snapshot: state.digest, actor_id: state.actorId || null,
      workflow_id: workflow.workflow_id, review_channel_id: workflow.review_channel_id,
      destination_channel_id: workflow.destination_channel_id } })
  });
}

const recapApprovalWorkflows = [
  { config: exclusiveRecapWorkflow, label: 'exclusive', engine: recapApprovalEngine(exclusiveRecapWorkflow, 'exclusive-recap-approvals', 'exclusive_discord_approval') },
  ...(writeupRecapWorkflow.enabled
    ? [{ config: writeupRecapWorkflow, label: 'writeup', engine: recapApprovalEngine(writeupRecapWorkflow, 'writeup-recap-approvals', 'writeup_discord_approval') }]
    : [])
];

async function queueDiscordRecapApprovals(date, rows) {
  if (!recapApprovalWorkflows.length) return;
  const due = reviewWindow({ date, today: pacificOperatingDate(), yesterday: previousPacificOperatingDate(), time: arizonaTimeNow(), morningAt: process.env.RECAP_MORNING_REVIEW_AT || '07:00' });
  if (!due) return;
  for (const workflow of recapApprovalWorkflows) {
    const groups = rows
      ? recapApprovalGroups({ date, rows, sourceChannelIds: workflow.config.source_channel_ids, grouping: workflow.config.grouping })
      : await cachedRecapGroups(date, workflow.config);
    if (!groups.length) continue;
    try {
      const receipts = await workflow.engine.prepare(groups);
      if (receipts.length) console.log(`Private ${workflow.label} recap approval receipts:`, JSON.stringify(receipts));
    } catch (error) {
      console.error(`Private ${workflow.label} recap approval delivery needs attention:`, error.message);
    }
  }
}

function stopTelegramMonitor(reason) {
  if (telegramTimer) {
    clearInterval(telegramTimer);
    telegramTimer = null;
  }
  if (telegramStopTimer) {
    clearTimeout(telegramStopTimer);
    telegramStopTimer = null;
  }
  console.log(`Telegram exclusive monitoring stopped: ${reason}`);
  const dailyAt = xMonitorDailyAt();
  if (dailyAt && process.env.TELEGRAM_READER_ENABLED === 'true' && !telegramDailyTimer) {
    const nextStart = nextArizonaDailyStartMs(dailyAt);
    telegramDailyTimer = setTimeout(() => {
      telegramDailyTimer = null;
      beginDailyTelegramMonitor();
    }, Math.max(0, nextStart - Date.now()));
    telegramDailyTimer.unref();
    console.log(`Telegram exclusive monitoring will resume at ${new Date(nextStart).toISOString()} for the next X-aligned daily window.`);
  }
}

function beginDailyTelegramMonitor() {
  const dailyAt = xMonitorDailyAt();
  if (!dailyAt || process.env.TELEGRAM_READER_ENABLED !== 'true' || !telegramReader) return;
  const now = new Date();
  const currentTime = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Phoenix', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).format(now);
  if (currentTime < dailyAt) {
    const startAt = nextArizonaDailyStartMs(dailyAt, now);
    telegramDailyTimer = setTimeout(() => {
      telegramDailyTimer = null;
      beginDailyTelegramMonitor();
    }, Math.max(0, startAt - now.getTime()));
    telegramDailyTimer.unref();
    console.log(`Telegram exclusive monitoring is scheduled to begin at ${new Date(startAt).toISOString()} (${dailyAt} Arizona time).`);
    return;
  }
  const dailyStopAt = xMonitorDailyStopAt();
  if (dailyStopAt && currentTime >= dailyStopAt) {
    stopTelegramMonitor(`today's X-aligned cutoff of ${dailyStopAt} Arizona time has passed`);
    return;
  }
  const interval = xMonitorIntervalMs();
  const run = () => void telegramReader.run().then(receipts => console.log('Cloud Telegram receipts:', JSON.stringify(receipts)));
  run();
  telegramTimer = setInterval(run, interval);
  telegramTimer.unref();
  console.log(`Telegram exclusive monitoring enabled at ${currentTime} Arizona time: checking every ${Math.round(interval / 60000)} minute(s) in the same ${dailyAt}-${dailyStopAt || 'open'} window as X; private approvals only.`);
  if (dailyStopAt) {
    const stopAtMs = arizonaDailyTimestampMs(dailyStopAt);
    telegramStopTimer = setTimeout(() => stopTelegramMonitor(`X-aligned daily cutoff of ${dailyStopAt} Arizona time reached`), Math.max(0, stopAtMs - Date.now()));
    telegramStopTimer.unref();
  }
}

function startTelegramReader() {
  if (process.env.TELEGRAM_READER_ENABLED !== 'true' || telegramReader) return;
  let config;
  try { config = telegramConfig(); }
  catch { console.error('Telegram configuration needs attention; existing Discord services remain active.'); return; }
  telegramReader = createTelegramReader({ config, channelFor: async () => {
    const channel = await approvedTextChannel(exclusivePickApprovalChannelId);
    const usesLegacyFallback = exclusivePickApprovalChannelId === pickApprovalChannelId;
    const expectedName = usesLegacyFallback ? /pick.approvals/i : /exclusive.*pick.*approvals/i;
    if (channel.guildId !== process.env.DISCORD_GUILD_ID || !expectedName.test(channel.name || '')) throw new Error('Unexpected private Telegram approval destination.');
    return channel;
  }, maxModelCalls: xMonitorModelCallLimit() ?? 2 });
  if (xMonitorDailyAt()) {
    beginDailyTelegramMonitor();
    return;
  }
  const run = () => void telegramReader.run().then(receipts => console.log('Cloud Telegram receipts:', JSON.stringify(receipts)));
  const interval = xMonitorIntervalMs();
  run(); telegramTimer = setInterval(run, interval); telegramTimer.unref();
  console.log(`Laptop-independent Telegram reader enabled: selected CAPPERS FREE channel only, private approvals only; checking every ${Math.round(interval / 60000)} minute(s).`);
}

function startInjuryReports() {
  let config;
  try { config = injuryConfig(); }
  catch { console.error('Injury configuration needs attention; existing Discord services remain active.'); return; }
  if (!config.enabled || !config.routes.length || injuryTimer) return;
  injuryDelivery = createInjuryDelivery({
    root: path.join(path.dirname(pickLogPath()), 'injury-reports'), routes: config.routes,
    channelFor: async (id) => {
      const channel = await approvedTextChannel(id);
      if (channel.guildId !== process.env.DISCORD_GUILD_ID || !/injur/i.test(channel.name || '')) throw new Error('Unexpected injury destination.');
      return channel;
    }
  });
  const run = () => void injuryDelivery.run().then(receipts => console.log('Cloud injury receipts:', JSON.stringify(receipts)));
  run(); injuryTimer = setInterval(run, 900000); injuryTimer.unref();
  console.log('Laptop-independent injury reports active: NFL and MLB, 15-minute updates, persistent daily message receipts.');
}

function canonicalFreePacket(row) {
  return {
    pick_id: row.pick_id,
    source: { publish_mode: 'independent_writeup' },
    analysis: { extraction: {
      sport: row.sport, league: row.league, event: row.event,
      selection: row.selection, line: row.published_line,
      odds_american: row.published_odds_american, units: row.units_risked,
      source_claims: []
    } }
  };
}

const manualFreePackets = new Map();

async function ingestManualFreePicks(date) {
  if (!freePickChannelId || !process.env.DISCORD_GUILD_ID) return;
  const channel = await approvedTextChannel(freePickChannelId);
  const messages = await channel.messages.fetch({ limit: 100 });
  const existingIds = new Set((await readPickLog()).map((row) => row.pick_id));
  const records = [...messages.values()]
    .map((message) => {
      const authorizedIds = new Set(pickApproverUserIds);
      if (message.member?.roles?.cache?.some((role) => publisherRoleIds.has(role.id))) authorizedIds.add(message.author.id);
      if (message.guild?.ownerId === message.author.id) authorizedIds.add(message.author.id);
      return manualFreePickRecord(message, {
        operatingDate: dailyPickOperatingDate,
        guildId: process.env.DISCORD_GUILD_ID,
        channelId: freePickChannelId,
        approverIds: authorizedIds,
      });
    })
    .filter((record) => record?.row.operating_date === date)
    .sort((a, b) => a.row.published_at.localeCompare(b.row.published_at));
  for (const record of records) {
    manualFreePackets.set(record.row.pick_id, record.packet);
    if (!existingIds.has(record.row.pick_id)) {
      await appendOfficialPick(record.row);
      existingIds.add(record.row.pick_id);
      console.log(`Indexed authorized manual Free Pick ${record.row.pick_id} for website/X delivery.`);
    }
  }
}

async function editorialPacket(row) {
    if (manualFreePackets.has(row.pick_id)) return manualFreePackets.get(row.pick_id);
    if (/^\d{8}-\d+-X$/.test(row.pick_id)) {
      try {
        const packet = JSON.parse(await fs.readFile(path.join(reviewQueueRoot, row.operating_date, `${row.pick_id.replace(/-X$/, '')}.json`), 'utf8'));
        return independentWriteupPacket(packet);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    return canonicalFreePacket(row);
  }

let communityRecordRows;
async function communityRecords(source){
  const {normalize,day}=require('./lib/editorial');
  const today=day(new Date().toISOString());
  if(!communityRecordRows)return 'the verified ledger is refreshing. check again shortly.';
  const rows=normalize(communityRecordRows,{guild:recapWorkflow.guild_id,
    experts:[expertPicksChannelId,...exclusiveRecapWorkflow.source_channel_ids],
    writeups:[...writeupChannelIds(),...writeupRecapWorkflow.source_channel_ids]});
  const overrides=await fs.readFile(path.join(path.dirname(pickLogPath()),'daily-editorial','overrides.json'),'utf8')
    .then(JSON.parse).catch(e=>{if(e.code==='ENOENT')return {};throw e;});
  return communityTools.tracker(rows,source,today,overrides);
}
const editorial = require('./lib/editorial-review').createEditorial({
  root: path.dirname(pickLogPath()), queue: reviewQueueRoot, client, readRows: readPickLog,
  guild: recapWorkflow.guild_id, review: socialPostApprovalChannelId, vip: recapWorkflow.website_vip_role_id,
  free: freePickChannelId, packet: editorialPacket, paused: pickWorkflowPaused,
  funnel: true,
  preview: async (expanded,now) => {
    communityRecordRows=expanded;
    const s=await dailyPreview({root:reviewQueueRoot,now,readRows:async()=>expanded,guild:recapWorkflow.guild_id,
      experts:[expertPicksChannelId,...exclusiveRecapWorkflow.source_channel_ids],
      writeups:[...writeupChannelIds(),...writeupRecapWorkflow.source_channel_ids]});
    console.log('KBH graded blind preview',s?previewCopy(s).split('\n').slice(0,2).join(' '):'no verified sample');
    return s && previewCopy(s);
  },
  experts: [...new Set([expertPicksChannelId, ...exclusiveRecapWorkflow.source_channel_ids])],
  writeups: [...new Set([...writeupChannelIds(), ...writeupRecapWorkflow.source_channel_ids])],
  authorized: m => m.author.id === m.guild.ownerId || recapWorkflow.reviewer_user_ids.includes(m.author.id) || pickApproverUserIds.has(m.author.id)
});

const freePickDelivery = createFreePickDelivery({
  root: path.join(path.dirname(pickLogPath()), 'free-pick-delivery'),
  channelId: freePickChannelId,
  readRows: readPickLog,
  ingest: ingestManualFreePicks,
  paused: pickWorkflowPaused,
  loadPacket: editorialPacket,
  verifyPost: async (row) => {
    const ref = row.post_reference.match(/\/channels\/(\d+)\/(\d+)\/(\d+)$/);
    if (!ref || ref[2] !== freePickChannelId) return false;
    const channel = await client.channels.fetch(ref[2]);
    const message = await channel.messages.fetch(ref[3]);
    return message.author.id === row.published_by;
  },
  notify: async (row, _site, packet) => emailFreePickGraphic(row, packet)
});

function startFreePickDelivery() {
  if (!freePickChannelId || freePickDeliveryTimer) return;
  const run = () => freePickDelivery.run().then((results) => {
    for (const receipt of results) console.log('Free Pick delivery receipt:', JSON.stringify(receipt));
  }).catch(() => console.error('Free Pick delivery recovery failed safely.'));
  void run();
  freePickDeliveryTimer = setInterval(run, 60000);
  freePickDeliveryTimer.unref();
  console.log('Free Pick delivery recovery active: current-day approved canonical posts only; 60-second interval.');
}

function startFreePickResultReplies() {
  if (!freePickChannelId || freePickResultReplyTimer) return;
  let approvalMode = null;
  try {
    approvalMode = freeResultApprovalConfig();
    if (!approvalMode && !resultReplyConfig()) return;
    if (approvalMode) {
      resultReplyConfig({ ...process.env, FREE_PICK_X_RESULT_REPLIES_ENABLED: 'true' });
      if (freePickResultReviewerIds.size !== 2) throw new Error('Kobe and the KBH owner must be result reviewers.');
      freePickResultApprovals = createFreePickResultApprovals({
        root: path.join(path.dirname(pickLogPath()), 'free-pick-result-approvals'),
        config: approvalMode, freePickChannelId, reviewerIds: freePickResultReviewerIds,
        guildId: process.env.DISCORD_GUILD_ID, rowsFor: readPickLog,
        channelFor: async (id) => {
          const channel = await client.channels.fetch(id, { force: true });
          if (!channel?.isTextBased() || channel.guildId !== process.env.DISCORD_GUILD_ID)
            throw new Error('Unexpected Free Pick result review channel.');
          if (!channel.permissionOverwrites.cache.get(channel.guildId)?.deny.has(PermissionFlagsBits.ViewChannel))
            throw new Error('Free Pick result review channel must be private.');
          const permissions = channel.permissionsFor(client.user);
          if (![PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks,
            PermissionFlagsBits.ReadMessageHistory].every(flag => permissions?.has(flag)))
            throw new Error('Kobe Bot lacks required permissions in the Free Pick result review channel.');
          for (const reviewerId of freePickResultReviewerIds) {
            const member = await channel.guild.members.fetch(reviewerId);
            if (![PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory].every(flag =>
              channel.permissionsFor(member)?.has(flag)))
              throw new Error(`Result reviewer ${reviewerId} cannot read the private review channel.`);
          }
          return channel;
        },
      });
    }
  } catch (error) { console.error('Free Pick result replies are not configured:', error.message); return; }
  let running = false;
  let weeklyRecordLogged = false;
  let reviewChannelVerified = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const now = new Date();
      for (let daysAgo = 0; daysAgo <= 2; daysAgo += 1) {
        const date = dailyPickOperatingDate(new Date(now.getTime() - daysAgo * 86400000));
        await ingestManualFreePicks(date);
        await autoGradePendingOfficialPicks(date, fetch, true);
      }
      const rows = await readPickLog();
      if (approvalMode && !reviewChannelVerified) {
        await freePickResultApprovals.verifyChannel();
        reviewChannelVerified = true;
        console.log('Free Pick result review channel verified for Kobe and KBH owner.');
      }
      if (!weeklyRecordLogged) {
        const start = dailyPickOperatingDate(new Date(now.getTime() - 6 * 86400000));
        const end = dailyPickOperatingDate(now);
        const snapshot = buildFreePickResults(rows.filter((row) => row.operating_date >= start && row.operating_date <= end), end, freePickChannelId);
        console.log('Verified Free Pick seven-day record:', JSON.stringify({ start, end, ...snapshot.overall, pending: snapshot.pending }));
        weeklyRecordLogged = true;
      }
      const receipts = approvalMode
        ? await freePickResultApprovals.scan(rows)
        : await syncFreePickResultReplies(rows, freePickChannelId);
      for (const receipt of receipts.filter((item) => item.status !== 'already_requested')) console.log('Free Pick result reply:', JSON.stringify(receipt));
    } catch (error) { console.error('Free Pick result reply scan needs attention:', error.message); }
    finally { running = false; }
  };
  void run();
  freePickResultReplyTimer = setInterval(run, 5 * 60 * 1000);
  freePickResultReplyTimer.unref();
  console.log(approvalMode
    ? 'Verified Free Pick result approvals active: 5-minute scan; X reply and Instagram result Story require Kobe or KBH owner approval.'
    : 'Verified Free Pick X result replies active: 5-minute scan after an official final.');
}

function startFreePickResultsSync() {
  const secret = process.env.FREE_PICK_SITE_PUBLISH_SECRET;
  if (!freePickChannelId || !secret) {
    console.warn('Verified Free Pick results website sync is not configured.');
    return;
  }
  const origin = (process.env.FREE_PICK_SITE_PUBLISH_URL || 'https://bettinghub-publisher.kobedirwin.workers.dev').replace(/\/$/, '');
  let lastContent = '';
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const snapshot = buildFreePickResults(await readPickLog(), dailyPickOperatingDate(new Date()), freePickChannelId);
      const content = JSON.stringify({ ...snapshot, generatedAt: null });
      if (content === lastContent) return;
      const response = await fetch(`${origin}/api/free-pick/results`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
        body: JSON.stringify(snapshot),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error(`website returned ${response.status}`);
      lastContent = content;
      console.log('Verified Free Pick results updated on the website.');
    } catch (error) {
      console.error('Verified Free Pick results sync needs attention:', error.message);
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(() => void run(), 60000);
  timer.unref();
}

function startVipResultsSync() {
  if (!process.env.VIP_FEED_URL || !process.env.VIP_FEED_TOKEN) return;
  const { sync } = require('./lib/vip-sync');
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const directory = path.dirname(pickLogPath());
      const rows = await publicResultRows({
        rows: recordEligibility(await readPickLog()).eligible, root: reviewQueueRoot, directory
      });
      await sync({ rows, directory, cfg: {
        guild: process.env.DISCORD_GUILD_ID, experts: [...new Set([expertPicksChannelId, ...exclusiveRecapWorkflow.source_channel_ids])],
        writeups: [...new Set([...writeupChannelIds(), ...writeupRecapWorkflow.source_channel_ids])]
      } });
    } catch (error) {
      console.error('VIP results sync held. Retrying in one minute.', error.name);
    } finally { running = false; }
  };
  void run();
  setInterval(() => void run(), 60000).unref();
}

function startPublicResultsSync() {
  const secret = process.env.FREE_PICK_SITE_PUBLISH_SECRET;
  if (!secret) {
    console.warn('Verified public results website sync is not configured.');
    return;
  }
  const origin = (process.env.FREE_PICK_SITE_PUBLISH_URL || 'https://bettinghub-publisher.kobedirwin.workers.dev').replace(/\/$/, '');
  let lastContent = '';
  let lastEligibility = '';
  let lastPublicResultsSyncHour = '';
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const eligibility = recordEligibility(await readPickLog());
      const eligibilitySummary = JSON.stringify({ eligiblePublications: eligibility.eligible.length, excluded: eligibility.excluded });
      if (eligibilitySummary !== lastEligibility) {
        console.log('Kobe-approved website record eligibility:', eligibilitySummary);
        lastEligibility = eligibilitySummary;
      }
      const rows = await publicResultRows({ rows: eligibility.eligible, root: reviewQueueRoot, directory: path.dirname(pickLogPath()) });
      const snapshot = buildPublicResults(rows, dailyPickOperatingDate(new Date()), new Date(), {
        expertChannelIds: [expertPicksChannelId], writeupChannelIds: writeupChannelIds(process.env)
      });
      const content = JSON.stringify({ ...snapshot, generatedAt: null });
      const syncHour = snapshot.generatedAt.slice(0, 13);
      // Refresh the read-only snapshot heartbeat hourly even when no game has
      // settled. This reads saved evidence; it never grades or invokes an AI.
      if (content === lastContent && syncHour === lastPublicResultsSyncHour) return;
      const response = await fetch(`${origin}/api/results`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
        body: JSON.stringify(snapshot),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error(`website returned ${response.status}`);
      lastContent = content;
      lastPublicResultsSyncHour = syncHour;
      console.log('Verified complete results updated on the website.');
    } catch (error) {
      console.error('Verified complete results sync needs attention:', error.message);
    } finally {
      running = false;
    }
  };
  void run();
  const timer = setInterval(() => void run(), 60000);
  timer.unref();
}

// A shared kill switch for new public pick posts. The collector has its own
// matching check, while this one protects existing Discord approval cards and
// manual /publish-pick posts during a pause.
async function pickWorkflowPaused() {
  try {
    const setting = JSON.parse(await fs.readFile(pickWorkflowPath, {
      encoding: 'utf8',
      signal: AbortSignal.timeout(2000)
    }));
    return setting.paused === true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    console.error('Unable to read pick workflow pause setting; blocking pick publication.', error);
    return true;
  }
}

function xMonitorIntervalMs(now = new Date()) {
  const overrideDate = (process.env.X_MONITOR_INTERVAL_OVERRIDE_DATE || '').trim();
  const overrideMs = (process.env.X_MONITOR_INTERVAL_OVERRIDE_MS || '').trim();
  const today = pacificClock(now).date;
  const regular = overrideDate && overrideMs && today >= overrideDate
    ? overrideMs : (process.env.X_MONITOR_INTERVAL_MS || 300000);
  const configured = Number(datedTimeOverride({ now,
    overrideDate: process.env.X_MONITOR_RECOVERY_DATE,
    overrideAt: process.env.X_MONITOR_RECOVERY_INTERVAL_MS,
    recurringAt: regular }));
  // Guard against an accidental rapid polling setting that could create an
  // unnecessary X API bill. Five minutes is the default; one minute is the floor.
  if (!Number.isFinite(configured) || configured < 60000) return 300000;
  return configured;
}

function pacificClock(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return { date: `${values.year}-${values.month}-${values.day}`, time: `${values.hour}:${values.minute}` };
}

function freeRecapEnabled() {
  // Both the administrative recap and the public free-pick results use the canonical log.
  return process.env.FREE_RECAP_ENABLED !== 'false';
}

function recapEmailConfigured() {
  return Boolean(recapNotificationQueueUrl && recapNotificationQueueSecret && recapNotificationRecipient);
}

function freeRecapCloseAt() {
  // Do not finalize a day's recap while new free picks can still be approved.
  // This defaults to the existing 11:00–15:00 Arizona X-monitoring window.
  const value = (process.env.FREE_RECAP_CLOSE_AT || xMonitorDailyStopAt() || '15:00').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    console.warn('Ignoring invalid FREE_RECAP_CLOSE_AT. Use HH:MM in Arizona time, for example 15:00.');
    return null;
  }
  return value;
}

function freeRecapIntervalMs() {
  const configured = Number(process.env.FREE_RECAP_INTERVAL_MS || 300000);
  return Number.isFinite(configured) && configured >= 60000 ? configured : 300000;
}

function arizonaTimeNow() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Phoenix', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return `${values.hour}:${values.minute}`;
}

function previousPacificOperatingDate(now = new Date()) {
  const [year, month, day] = pacificOperatingDate(now).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day) - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

async function readFreeRecapState() {
  try {
    return JSON.parse(await fs.readFile(freeRecapStatePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { dates: {} };
    throw error;
  }
}

async function saveFreeRecapState(state) {
  await fs.mkdir(path.dirname(freeRecapStatePath), { recursive: true });
  await fs.writeFile(freeRecapStatePath, `${JSON.stringify(state, null, 2)}\n`);
}

async function queueRecapNotification({ id, subject, body }) {
  if (!recapNotificationQueueUrl || !recapNotificationQueueSecret || !recapNotificationRecipient) return 'NOT_CONFIGURED';
  const response = await auditedFetch(`${recapNotificationQueueUrl}/api/queue/recap-notifications`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${recapNotificationQueueSecret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, recipient: recapNotificationRecipient, subject, body })
  }, {
    service: 'cloudflare-worker',
    endpointClass: '/api/queue/recap-notifications',
    callerComponent: 'bot/index',
    triggerType: 'recap_queue',
    workflowId: id
  });
  if (response.status === 409) return 'ALREADY_QUEUED';
  if (!response.ok) throw new Error(`Recap email queue returned ${response.status}.`);
  return 'QUEUED';
}

async function autoGradePendingOfficialPicks(date, fetchImpl = fetch, freeOnly = false) {
  const attempts = new Map();
  if (process.env.AUTO_GRADE_FREE_PICKS === 'false') return attempts;
  const rows = await readPickLog();
  const freePickIds = freeOnly ? new Set(freeRows(rows, freePickChannelId).map((row) => row.pick_id)) : null;
  const pending = rows.filter((row) => (
    row.operating_date === date
    && isPublishedRow(row)
    && (!freeOnly || freePickIds.has(row.pick_id))
    && resultFor(row) === 'PENDING'
  ));
  for (let row of pending) {
    await recordGradeAttempt({ pickId: row.pick_id, result: null, status: 'STARTED', provider: 'ESPN' });
    let groupedSourceReason = '';
    const packetPath = sourcePacketPath(reviewQueueRoot, row.pick_id);
    if (packetPath) {
      try {
        const packet = JSON.parse(await fs.readFile(packetPath, 'utf8'));
        groupedSourceReason = publicationGradeHold(row, packet);
        if (!groupedSourceReason) {
          const hydrated = hydrateCanonicalPlayer(row, packet);
          if (hydrated !== row) row = await updateOfficialPick(row.pick_id, { selection: hydrated.selection });
        }
      } catch {
        groupedSourceReason = publicationGradeHold(row, null);
      }
    }
    const grade = groupedSourceReason ? { status: 'PENDING', reason: groupedSourceReason } : await gradePickFromEspn(row, {
      fetchImpl,
      onProgress: freeOnly && process.env.FREE_PICK_X_PROGRESS_ENABLED === 'true' ? async context => {
        const progress = require('./lib/free-pick-progress');
        const receipt = await progress.send(row, progress.checkpoint(context));
        if (receipt) console.log('Free Pick X checkpoint', receipt);
      } : undefined
    });
    attempts.set(row.pick_id, grade);
    if (grade.status !== 'GRADED') {
      await recordGradeAttempt({
        pickId: row.pick_id,
        result: null,
        status: grade.status || 'PENDING',
        provider: 'ESPN',
        sourceReference: grade.source || null,
        snapshot: grade,
        errorDetail: grade.reason || 'Not enough verified ESPN data.'
      });
      console.log(`Automatic grading kept ${row.pick_id} pending: ${grade.reason || 'not enough verified ESPN data'}.`);
      continue;
    }
    const updated = await updateOfficialPick(row.pick_id, {
      result: grade.result,
      status: 'GRADED',
      score_or_outcome: grade.outcome,
      result_verified_source: `Verified final result: ${grade.source}`,
      result_verified_at: new Date().toISOString(),
      graded_by: grade.source.includes('wtatennis.com/') ? 'reviewed:primary-source' : 'auto:espn'
    });
    const net = netUnitsFor(updated);
    if (net !== null) await updateOfficialPick(row.pick_id, { net_units: net });
    await recordGradeAttempt({
      pickId: row.pick_id,
      result: grade.result,
      status: 'GRADED',
      provider: 'ESPN',
      sourceReference: grade.source || null,
      snapshot: grade
    });
    console.log(`Automatically graded ${row.pick_id} as ${grade.result} from ESPN.`);
  }
  return attempts;
}

function recapEmailBody(embeds) {
  return embeds.map((embed) => embed.description || '').filter(Boolean).join('\n\n');
}

async function queueRecapParts({ id, subject, body }) {
  const parts = splitRecapBody(body);
  for (let index = 0; index < parts.length; index += 1) {
    await queueRecapNotification({
      id: parts.length === 1 ? id : `${id}-part-${index + 1}`,
      subject: parts.length === 1 ? subject : `${subject} (${index + 1}/${parts.length})`,
      body: parts[index]
    });
  }
  return 'QUEUED';
}

async function queueMorningRecapReview({ date, rows, attempts, state }) {
  const window = reviewWindow({ date, today: pacificOperatingDate(), yesterday: previousPacificOperatingDate(), time: arizonaTimeNow(), morningAt: process.env.RECAP_MORNING_REVIEW_AT || '07:00' });
  if (!window) return;
  const statusKey = window.key === 'nightly' ? 'review_status' : 'morning_review_status';
  const snapshotKey = window.key === 'nightly' ? 'review_snapshot' : 'morning_review_snapshot';
  const prior = state.dates?.[date] || {};
  if (prior[statusKey] === 'QUEUED') return;
  // Persist a fixed snapshot before delivery so partial-send retries cannot
  // mix different result snapshots under the same idempotency keys.
  const review = prior[snapshotKey] || buildRecapReview({ date, rows, attempts });
  if (!review) return;
  state.dates = { ...(state.dates || {}), [date]: { ...prior, [snapshotKey]: review, [statusKey]: 'PREPARED' } };
  await saveFreeRecapState(state);
  for (let index = 0; index < review.parts.length; index += 1) {
    await queueRecapNotification({
      id: `${window.id}-part-${index + 1}`,
      subject: `Kobe's Betting Hub — Private ${window.label} recap review (${date}) ${index + 1}/${review.parts.length}`,
      body: review.parts[index]
    });
  }
  await recordRecapRun({ operatingDate: date, includedPickIds: review.includedPickIds,
    status: 'REVIEW_QUEUED', recipient: recapNotificationRecipient,
    content: review.parts.join(''), details: { provisional: true, parts: review.parts.length, window: window.key } });
  state.dates[date] = { ...state.dates[date], [statusKey]: 'QUEUED', [`${window.key}_review_queued_at`]: new Date().toISOString() };
  await saveFreeRecapState(state);
  console.log(`Private ${window.label} recap review for ${date} queued in ${review.parts.length} part(s); unresolved results remain explicitly pending.`);
}

async function publishDueFreeRecap(date) {
  if (freeRecapInProgress || (!recapEmailConfigured() && !recapWorkflow.enabled)) return;
  if (!reviewWindow({ date, today: pacificOperatingDate(), yesterday: previousPacificOperatingDate(), time: arizonaTimeNow(), morningAt: process.env.RECAP_MORNING_REVIEW_AT || '07:00' })) return;
  freeRecapInProgress = true;
  try {
    const state = await readFreeRecapState();
    const prior = state.dates?.[date];
    if (prior?.status === 'EMAIL_SENT') {
      await queueDiscordRecapApprovals(date);
      return;
    }
    if (prior?.status === 'PUBLISHED') {
      // A recap can be posted before the optional email queue is configured. Once
      // configured, catch that one up without reposting the Discord recap.
      const emailAlreadyHandled = ['QUEUED', 'ALREADY_QUEUED'].includes(prior.email_status);
      if (!emailAlreadyHandled) {
        const rows = await readPickLog();
        const embeds = buildLogRecapEmbeds({ date, rows });
        const includedPickIds = recapRows(rows, date).map((row) => row.pick_id);
        const legacyRecap = buildCapperRecap({ date, rows });
        if (legacyRecap.pending) throw new Error('Legacy final recap requires verified individual-wager results before recovery.');
        const content = legacyRecap.body;
        await recordRecapRun({ operatingDate: date, includedPickIds, status: 'EMAIL_SEND_STARTED', recipient: recapNotificationRecipient, content, details: { recovered_from_legacy_state: true } });
        const emailStatus = await queueRecapParts({
          id: `official-recap-final-${date}`,
          subject: `Kobe's Betting Hub — Daily Recap (${date})`,
          body: content
        });
        await recordRecapRun({ operatingDate: date, includedPickIds, status: emailStatus, recipient: recapNotificationRecipient, content, details: { recovered_from_legacy_state: true } });
        state.dates[date] = { ...prior, email_status: emailStatus, email_queued_at: new Date().toISOString() };
        await saveFreeRecapState(state);
      }
      await queueDiscordRecapApprovals(date);
      return;
    }
    let rows = await readPickLog();
    let picks = rows.filter((row) => (
      row.operating_date === date
      && isPublishedRow(row)
    ));
    if (!picks.length) {
      console.log(`No successfully published official picks were logged for ${date}; no recap email was sent.`);
      return;
    }
    const gradingFetch = createGradingFetch();
    const gradingAttempts = await autoGradePendingOfficialPicks(date, gradingFetch);
    rows = await readPickLog();
    const wagers = await gradeWagerRows({ rows, date, root: reviewQueueRoot,
      file: path.join(path.dirname(pickLogPath()), `wager-results-${date}.json`),
      grade: process.env.AUTO_GRADE_FREE_PICKS === 'false'
        ? async () => ({ status: 'PENDING', reason: 'Automatic grading is disabled.' })
        : row => gradePickFromEspn(row, { fetchImpl: gradingFetch }),
      onAttempt: async (parentId, wagerId, attempt) => recordGradeAttempt({
        pickId: parentId, result: attempt.result || null, status: attempt.status || 'PENDING',
        provider: 'ESPN', sourceReference: attempt.source || null,
        snapshot: { ...attempt, wager_id: wagerId }, errorDetail: attempt.reason || null
      }) });
    rows = wagers.rows;
    for (const [id, attempt] of wagers.attempts) gradingAttempts.set(id, attempt);
    picks = recapRows(rows, date);
    await queueDiscordRecapApprovals(date, rows);
    // Discord review remains operational if the optional email sender is absent.
    if (!recapEmailConfigured()) return;
    await queueMorningRecapReview({ date, rows, attempts: gradingAttempts, state });
    if (picks.some((row) => resultFor(row) === 'PENDING')) {
      const pending = picks.filter((row) => resultFor(row) === 'PENDING');
      const isCurrentOperatingDay = date === pacificOperatingDate();
      const closeAt = freeRecapCloseAt();
      if (isCurrentOperatingDay && (!closeAt || arizonaTimeNow() < closeAt)) {
        console.log(`Official recap for ${date} will become eligible after the ${closeAt || 'configured'} Arizona pick window closes.`);
        return;
      }
      // A live game is normal, not a recap exception. Wait until ESPN marks
      // every event final before alerting Kobe about an actually unresolved row.
      if (pending.some((row) => gradingAttempts.get(row.pick_id)?.reason === 'The ESPN event is not final.')) {
        console.log(`Official recap for ${date} is waiting for the last game to become final on ESPN.`);
        return;
      }
      const pendingIds = pending.map((row) => row.pick_id).join(', ');
      const previous = state.dates?.[date] || {};
      const notice = planPendingRecapNotice({ date, pendingIds, previous });
      if (notice.shouldQueue) {
        const pendingContent = `Pending verified results: ${pendingIds}`;
        await recordRecapRun({
          operatingDate: date,
          includedPickIds: pending.map((row) => row.pick_id),
          status: 'PENDING_NOTICE_SEND_STARTED',
          recipient: recapNotificationRecipient,
          content: pendingContent,
          details: { pending_ids: pendingIds }
        });
        const emailStatus = await queueRecapNotification({
          id: notice.id,
          subject: `Kobe's Betting Hub — Daily recap waiting (${date})`,
          body: `The daily recap for ${date} is waiting for verified results for: ${pendingIds}.\n\nThe bot will retry ESPN grading and email the recap for Kobe's review once every result is settled.`
        });
        await recordRecapRun({
          operatingDate: date,
          includedPickIds: pending.map((row) => row.pick_id),
          status: `PENDING_RESULTS_${emailStatus}`,
          recipient: recapNotificationRecipient,
          content: pendingContent,
          details: { pending_ids: pendingIds }
        });
        state.dates = { ...(state.dates || {}), [date]: queuedPendingRecapNotice(notice, emailStatus, new Date().toISOString()) };
        await saveFreeRecapState(state);
      } else if (previous.pending_ids !== pendingIds) {
        state.dates = { ...(state.dates || {}), [date]: notice.state };
        await saveFreeRecapState(state);
      }
      console.log(`Official recap for ${date} is waiting for ${pending.length} verified result(s).`);
      return;
    }
    if (date === pacificOperatingDate() && arizonaTimeNow() < freeRecapCloseAt()) return;
    const embeds = buildLogRecapEmbeds({ date, rows });
    const capperRecap = buildCapperRecap({ date, rows, attempts: gradingAttempts });
    if (capperRecap.pending) throw new Error('Final recap blocked: unverified individual-wager results remain.');
    const content = capperRecap.body;
    const includedPickIds = picks.map((row) => row.pick_id);
    let emailStatus;
    try {
      await recordRecapRun({ operatingDate: date, includedPickIds, status: 'EMAIL_SEND_STARTED', recipient: recapNotificationRecipient, content });
      emailStatus = await queueRecapParts({
        id: `official-recap-final-${date}`,
        subject: `Kobe's Betting Hub — Daily Recap (${date})`,
        body: content
      });
    } catch (error) {
      await recordRecapRun({ operatingDate: date, includedPickIds, status: 'EMAIL_FAILED', recipient: recapNotificationRecipient, content, errorDetail: error instanceof Error ? error.message : String(error) });
      state.dates[date] = { ...(state.dates[date] || {}), status: 'EMAIL_PENDING', scope: 'official', email_status: 'FAILED' };
      await saveFreeRecapState(state);
      throw error;
    }
    await recordRecapRun({ operatingDate: date, includedPickIds, status: emailStatus, recipient: recapNotificationRecipient, content });
    state.dates[date] = { ...(state.dates[date] || {}), status: 'EMAIL_SENT', scope: 'official', emailed_at: new Date().toISOString(), email_status: emailStatus };
    await saveFreeRecapState(state);
    console.log(`Emailed automatic official-pick recap for ${date} to the configured Kobe recipient.`);
  } catch (error) {
    console.error(`Automatic free-pick recap failed: ${error instanceof Error ? error.message : error}`);
  } finally {
    freeRecapInProgress = false;
  }
}

let resultsBacklogCursor = null;
async function recoverOlderResults() {
  if (freeRecapInProgress || process.env.AUTO_GRADE_FREE_PICKS === 'false') return;
  freeRecapInProgress = true;
  try {
    if (resultsBacklogCursor === null) resultsBacklogCursor = await readResultsBacklogCursor(path.dirname(pickLogPath()));
    const gradingFetch = createGradingFetch();
    const report = await recoverResultsBacklog({ rows: await readPickLog(),
      beforeDate: previousPacificOperatingDate(), root: reviewQueueRoot,
      directory: path.dirname(pickLogPath()), cursor: resultsBacklogCursor,
      grade: row => gradePickFromEspn(row, { fetchImpl: gradingFetch }),
      updatePick: updateOfficialPick,
      onAttempt: (parentId, wagerId, attempt) => recordGradeAttempt({
        pickId: parentId, result: attempt.result || null, status: attempt.status || 'PENDING',
        provider: 'ESPN', sourceReference: attempt.source || null,
        snapshot: { ...attempt, wager_id: wagerId, recovery: true }, errorDetail: attempt.reason || null
      }) });
    resultsBacklogCursor = report.nextCursor;
    console.log(`Historical result recovery: ${report.pendingBefore} unresolved wagers; ${report.attempted} checked; ${report.recovered} verified outcomes recovered.`);
    for (const attempt of report.attempts) console.log('Historical result verification:', JSON.stringify(attempt));
  } catch (error) { console.error('Historical result recovery needs attention:', error.message); }
  finally { freeRecapInProgress = false; }
}

function startFreeRecapSchedule() {
  if (!freeRecapEnabled()) {
    console.log('Automatic daily recaps are disabled. Set FREE_RECAP_ENABLED=true to resume them.');
    return;
  }
  if (!recapEmailConfigured() && !recapWorkflow.enabled) {
    console.warn('Automatic daily recap emails are unavailable: configure the recap notification queue and Kobe recipient.');
    return;
  }
  if (!freeRecapCloseAt()) return;
  const run = () => void (async () => {
    // Send only the previous operating day's verified recap in the morning.
    const date = previousPacificOperatingDate();
    await publishDueFreeRecap(date);
    await recoverOlderResults();
  })();
  const interval = freeRecapIntervalMs();
  freeRecapTimer = setInterval(run, interval);
  run();
    console.log(`Automatic official-pick recaps check every ${Math.round(interval / 60000)} minute(s) after ${process.env.RECAP_MORNING_REVIEW_AT || '07:00'} Arizona for the previous operating day; final delivery still waits for verified results.`);
    console.log('Private recap approvals become eligible in the morning; unresolved results remain pending. Free Pick result publishing requires separate social approval.');
    if (recapApprovalWorkflows.length) console.log('Writeup and exclusive recaps queue to separate private approval channels. Only Kobe’s exact-card approval can send to either member recap destination; pending results stay blocked.');
}

function trendsDailyTime() {
  const value = (process.env.TRENDS_DAILY_AT || '11:00').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    console.warn('Ignoring invalid TRENDS_DAILY_AT. Use HH:MM in California time, for example 11:00.');
    return null;
  }
  return value;
}

async function publishScheduledTrends() {
  if (trendsPublicationInProgress || process.env.TRENDS_AUTO_PUBLISH_ENABLED !== 'true') return;
  const scheduledTime = trendsDailyTime();
  const now = pacificClock();
  if (!scheduledTime || now.time !== scheduledTime) return;

  trendsPublicationInProgress = true;
  try {
    for (const league of ['mlb', 'nfl']) {
      if (!trendsChannelMap.has(league)) {
        console.warn(`Skipping ${league.toUpperCase()} trends: no approved destination in TRENDS_CHANNEL_MAP.`);
        continue;
      }
      if (await alreadyPublishedTrend({ league, date: now.date })) continue;
      const report = await generateTrendReport({ league, date: now.date });
      if (report.matchups.length === 0) {
        console.log(`Skipping ${report.league} trends for ${now.date}: ESPN has no listed games.`);
        continue;
      }
      await saveTrendReport(report);
      const channel = await approvedTextChannel(trendsChannelMap.get(league));
      const messages = [];
      for (const embed of reportEmbeds(report)) messages.push(await channel.send({ embeds: [embed] }));
      await markTrendPublished({ league, date: now.date, channelId: channel.id, messageIds: messages.map((message) => message.id) });
      console.log(`Published scheduled ${report.league} trends for ${now.date} to #${channel.name || channel.id}.`);
    }
  } catch (error) {
    console.error('Scheduled trends publication failed:', error);
  } finally {
    trendsPublicationInProgress = false;
  }
}

function startTrendsSchedule() {
  if (process.env.TRENDS_TEAM_RANKS_ENABLED === 'true' &&
      process.env.DISCORD_GUILD_ID) {
    void ensureRankChannels(client, process.env.DISCORD_GUILD_ID, [...vipRoleIds()], reviewQueueRoot)
      .then(channels => console.log('VIP rank channels verified:', JSON.stringify(
        Object.fromEntries(Object.entries(channels).map(([sport, sections]) =>
          [sport, Object.fromEntries(Object.entries(sections).map(([section, channel]) =>
            [section, channel.id]))])))))
      .catch(error => console.error('VIP rank channel provision held:', error.message));
    let rankRefreshInFlight = false;
    let lastRankAttemptAt = 0;
    const refreshRanks = () => {
      if (rankRefreshInFlight || Date.now() - lastRankAttemptAt < 10 * 60_000) return;
      lastRankAttemptAt = Date.now();
      rankRefreshInFlight = true;
      // NBA player box scores require BALLDONTLIE ALL-STAR access. Keep NFL
      // rank updates running when that access ends; never refresh stale NBA
      // sheets from an unsupported public feed.
      const sports = sportsControl.accessEnds('nba') || !process.env.BDL_NBA_API_KEY
        ? ['NFL'] : ['NBA', 'NFL'];
      void updateTeamRanks({ client,
        guildId: process.env.DISCORD_GUILD_ID, vipIds: [...vipRoleIds()],
        root: reviewQueueRoot, bdlKey: process.env.BDL_NBA_API_KEY, sports })
        .catch(error => console.error('Tuesday team ranks held:', error.message))
        .finally(() => { rankRefreshInFlight = false; });
    };
    refreshRanks();
    const rankTimer = setInterval(refreshRanks, 60_000);
    rankTimer.unref();
  }
  // Live publication is deliberately off until a private TEST has been seen
  // and the owner approves enabling this explicit flag.
  if (process.env.TRENDS_DAILY_FEED_ENABLED === 'true') {
    const feedAttempts = new Map();
    const runDailyFeed = async () => {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles',
        hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
      if (Number(parts.find(part => part.type === 'hour')?.value) !== 8) return;
      const controls = await sportsControl.read(reviewQueueRoot);
      for (const sport of ['NBA', 'NFL', 'CFB', 'CBB']) {
        const attemptKey = `${bulkPanel.serviceDate()}-${sport}`;
        if (Date.now() - (feedAttempts.get(attemptKey) || 0) < 30 * 60_000) continue;
        feedAttempts.set(attemptKey, Date.now());
        try {
        if (!sportsControl.isEnabled(sport.toLowerCase(), controls,
          await sportsKeyOptions())) continue;
        const destinations = {
          NBA: [process.env.TRENDS_NBA_CHANNEL_ID, '🏀・nba-high-hit-rates'],
          NFL: [process.env.TRENDS_NFL_CHANNEL_ID, '🏈・nfl-high-hit-rates'],
          CFB: [process.env.TRENDS_CFB_CHANNEL_ID || '1571961347892183166', '🏈・cfb-high-hit-rates'],
          CBB: [process.env.TRENDS_CBB_CHANNEL_ID || '1571961526397702324', '🏀・cbb-high-hit-rates']
        };
        const [id, channelName] = destinations[sport];
        if (!id) continue;
        const channel = await client.channels.fetch(id);
        const categoryId = sport === 'NBA'
          ? (process.env.TRENDS_NBA_CATEGORY_ID || '1562152752044580894')
          : (process.env.TRENDS_PRIVATE_CATEGORY_ID || '1571283598571475036');
        if (channel?.guildId !== process.env.DISCORD_GUILD_ID || channel.parentId !== categoryId ||
            channel.name !== channelName ||
            channel.permissionsFor(channel.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) !== false ||
            ![...vipRoleIds()].every(id => channel.permissionsFor(channel.guild.roles.cache.get(id))
              ?.has(PermissionFlagsBits.ViewChannel) === true))
          throw new Error(`${sport} feed destination is not verified VIP-only`);
        const report = await prepareDailyFeed({ sport, root: reviewQueueRoot,
          oddsKey: process.env.ODDS_API_KEY, bdlKey: process.env.BDL_NBA_API_KEY,
          collegeBaseUrl: process.env.FREE_PICK_SITE_PUBLISH_URL ||
            'https://bettinghub-publisher.kobedirwin.workers.dev',
          collegeSecret: process.env.FREE_PICK_SITE_PUBLISH_SECRET,
          threshold: controls.feedThreshold || 80 });
        await publishDailyFeed({ root: reviewQueueRoot, report, channel });
        } catch (error) { console.error(`${sport} daily trend feed held:`, error.message); }
      }
    };
    const feedTick = () => void runDailyFeed().catch(error =>
      console.error('Trends daily feed held:', error.message));
    feedTick();
    const feedTimer = setInterval(feedTick, 60_000);
    feedTimer.unref();
  }
  // The inventory uses only the quota-free events endpoint. It is a durable
  // research receipt; it never sends a member-facing trend or charges credits.
  if (process.env.ODDS_API_KEY) {
    const runInventory = async () => {
      const state = await sportsControl.read(reviewQueueRoot);
      const sports = sportsControl.enabledSports(state).map(id => id.toUpperCase())
        .filter(id => ['NBA', 'NFL', 'MLB', 'NHL'].includes(id));
      if (!sports.length) return;
      return scanDailyTrends({ root: reviewQueueRoot,
        apiKey: process.env.ODDS_API_KEY, sports }).then(report => {
      if (!report.existing) console.log('Trends daily inventory:', JSON.stringify({
        date: report.serviceDate, events: Object.fromEntries(Object.entries(report.leagues)
          .map(([sport, league]) => [sport, league.events.length])),
        eligibleCombos: report.popularity.eligibleCombos, publication: report.publication
      }));
      });
    };
    const inventory = () => void runInventory().catch(error =>
      console.error('Trends daily inventory failed:', error.message));
    inventory();
    const inventoryTimer = setInterval(inventory, 10 * 60 * 1000);
    inventoryTimer.unref();
  } else console.warn('Trends daily inventory held: ODDS_API_KEY is missing.');
  // Kobe switched Trends-tool to member-requested delivery only. Keep the
  // quota-free inventory refresh above, but never start channel publishers.
  console.log('Trends-tool channel auto-posts disabled; inventory refresh remains active.');
  return;
  // Separate opt-in from the retired ESPN publisher. A paid data key, exact
  // private destination and current source checks are all required.
  if (process.env.TRENDS_NBA_AUTO_ENABLED === 'true') {
    const channelId = process.env.TRENDS_NBA_CHANNEL_ID || trendsChannelMap.get('nba');
    const categoryId = process.env.TRENDS_PRIVATE_CATEGORY_ID || '1571283598571475036';
    if (!process.env.ODDS_API_KEY || !process.env.BDL_NBA_API_KEY || !channelId) {
      console.error('NBA Trends auto publisher held: Odds API key, NBA data key or private channel is missing.');
    } else {
      const channelFor = async id => {
        const channel = await client.channels.fetch(id);
        if (channel?.id !== channelId || channel.guildId !== process.env.DISCORD_GUILD_ID ||
            channel.parentId !== categoryId || !channel.isTextBased() ||
            channel.permissionsFor(channel.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) !== false ||
            channel.permissionsFor(client.user)?.has(PermissionFlagsBits.SendMessages) !== true)
          throw new Error('NBA Trends destination is not verified private and writable');
        return channel;
      };
      const runNba = async () => {
        try {
          const receipt = await scanNbaAuto({ root: reviewQueueRoot,
            apiKey: process.env.ODDS_API_KEY, bdlKey: process.env.BDL_NBA_API_KEY,
            channelId, channelFor });
          if (!receipt.existing && !['waiting', 'reserved_elsewhere'].includes(receipt.status))
            console.log('NBA Trends automation receipt:', JSON.stringify(receipt));
        } catch (error) { console.error('NBA Trends automation held:', error.message); }
        try {
          const receipts = await refreshPublishedNbaTrends({ root: reviewQueueRoot,
            apiKey: process.env.ODDS_API_KEY, bdlKey: process.env.BDL_NBA_API_KEY,
            channelFor });
          const changes = receipts?.filter(row => ['started', 'near_tip_checked',
            'needs_reconciliation'].includes(row.status)) || [];
          if (changes.length) console.log('NBA Trends refresh receipts:', JSON.stringify(changes));
        } catch (error) { console.error('NBA Trends refresh held:', error.message); }
      };
      void runNba();
      const nbaTimer = setInterval(() => void runNba(), 5 * 60 * 1000);
      nbaTimer.unref();
    }
  }
  if (process.env.TRENDS_NFL_AUTO_ENABLED === 'true') {
    const channelId = process.env.TRENDS_NFL_CHANNEL_ID || trendsChannelMap.get('nfl') || '1571285640409256056';
    const categoryId = process.env.TRENDS_PRIVATE_CATEGORY_ID || '1571283598571475036';
    if (!process.env.ODDS_API_KEY || !channelId) {
      console.error('NFL Trends auto publisher held: Odds API key or private channel is missing.');
    } else {
      const channelFor = async id => {
        const channel = await client.channels.fetch(id);
        if (channel?.id !== channelId || channel.guildId !== process.env.DISCORD_GUILD_ID ||
            channel.parentId !== categoryId || !channel.isTextBased() ||
            channel.permissionsFor(channel.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) !== false ||
            channel.permissionsFor(client.user)?.has(PermissionFlagsBits.SendMessages) !== true)
          throw new Error('NFL Trends destination is not verified private and writable');
        return channel;
      };
      const runNfl = () => scanNflAuto({ root: reviewQueueRoot,
        apiKey: process.env.ODDS_API_KEY, channelId, channelFor }).then(receipt => {
        if (!receipt.existing && !['waiting', 'reserved_elsewhere'].includes(receipt.status))
          console.log('NFL Trends automation receipt:', JSON.stringify(receipt));
      }).catch(error => console.error('NFL Trends automation held:', error.message));
      void runNfl();
      const nflTimer = setInterval(() => void runNfl(), 10 * 60 * 1000);
      nflTimer.unref();
    }
  }
  if (process.env.TRENDS_NBA_POPULAR_ENABLED === 'true') {
    const channelId = process.env.TRENDS_POPULAR_CHANNEL_ID;
    const categoryId = process.env.TRENDS_PRIVATE_CATEGORY_ID || '1571283598571475036';
    if (!process.env.ODDS_API_KEY || !channelId) {
      console.error('Cross-sport popular-trends held: odds key or private channel is missing.');
    } else {
      const channelFor = async id => {
        const channel = await client.channels.fetch(id);
        if (channel?.id !== channelId || channel.guildId !== process.env.DISCORD_GUILD_ID ||
            channel.parentId !== categoryId || !channel.isTextBased() ||
            channel.permissionsFor(channel.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) !== false ||
            channel.permissionsFor(client.user)?.has(PermissionFlagsBits.SendMessages) !== true)
          throw new Error('Popular-trends destination is not verified private and writable');
        return channel;
      };
      const runPopular = () => scanCrossSportPopular({ root: reviewQueueRoot,
        oddsKey: process.env.ODDS_API_KEY, bdlKey: process.env.BDL_NBA_API_KEY,
        channelId, channelFor }).then(receipt => {
        if (!receipt.existing && !['waiting', 'reserved_elsewhere'].includes(receipt.status))
          console.log('Cross-sport popular-trends receipt:', JSON.stringify(receipt));
      }).catch(error => console.error('Cross-sport popular-trends held:', error.message));
      void runPopular();
      const popularTimer = setInterval(() => void runPopular(), 10 * 60 * 1000);
      popularTimer.unref();
    }
  }
  // Trend sheets now require the same Kobe approval as every other member-
  // facing post. This intentionally replaces the old direct auto-publish path.
  if (process.env.TRENDS_AUTO_PUBLISH_ENABLED === 'true') {
    console.warn('Ignoring TRENDS_AUTO_PUBLISH_ENABLED: Trends must be approved in #pick-approvals before posting.');
  }
}

async function runPrivateTrendsV2TestOnStart() {
  if (process.env.TRENDS_V2_TEST_ON_START !== 'true') return;
  const channel = await client.channels.fetch('1571966609881309375');
  const categoryId = process.env.TRENDS_PRIVATE_CATEGORY_ID || '1571283598571475036';
  if (channel?.guildId !== process.env.DISCORD_GUILD_ID ||
      channel.parentId !== categoryId || channel.name !== '🧪・trends-test' ||
      channel.permissionsFor(channel.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) !== false)
    throw new Error('Trends v2 TEST destination is not verified private');
  const controls = await sportsControl.read(reviewQueueRoot);
  for (const sport of ['NBA', 'NFL']) {
    if (sportsControl.accessEnds(sport.toLowerCase())) {
      console.warn(`${sport} private TEST held: provider access ended.`);
      continue;
    }
    try {
      const report = await prepareDailyFeed({ sport, root: reviewQueueRoot,
        oddsKey: process.env.ODDS_API_KEY, bdlKey: process.env.BDL_NBA_API_KEY,
        threshold: controls.feedThreshold || 80 });
      const receipt = await publishDailyFeed({ root: reviewQueueRoot, report,
        channel, test: true });
      if (!receipt.messageIds?.length) throw new Error('No qualifying current prop today');
      const observed = await channel.messages.fetch(receipt.messageIds[0]);
      if (!observed?.content?.startsWith('**TEST — NOT A PICK'))
        throw new Error('TEST message was not visible with its label');
      console.log(`Trends v2 private ${sport} TEST visible: https://discord.com/channels/${channel.guildId}/${channel.id}/${observed.id}`);
    } catch (error) { console.warn(`Trends v2 private ${sport} TEST held:`, error.message); }
  }
}

async function runRankPreflightOnStart() {
  if (process.env.TRENDS_RANK_PREFLIGHT_ON_START !== 'true') return;
  for (const sport of ['NBA', 'NFL']) {
    if (sport === 'NBA' && sportsControl.accessEnds('nba')) {
      console.warn('NBA rank preflight held: provider access ended.');
      continue;
    }
    try {
      const { sheet } = await rankSnapshot.refresh({ root: reviewQueueRoot,
        sport, bdlKey: process.env.BDL_NBA_API_KEY });
      const positionMetrics = Object.values(sheet.position || {}).flatMap(metrics =>
        Object.values(metrics).filter(rows => rows.filter(row => Number.isInteger(row.rank)).length ===
          (sport === 'NBA' ? 30 : 32)));
      console.log(`Trends ${sport} rank preflight: ${sheet.dataDate} data date; ` +
        `${sheet.offense?.[sport === 'NBA' ? 'pts' : 'points']?.length || 0} teams; ` +
        `${positionMetrics.length} complete position metrics. No channel post.`);
    } catch (error) { console.warn(`Trends ${sport} rank preflight held:`, error.message); }
  }
}

function trendsInboxPollIntervalMs() {
  const configured = Number(process.env.TRENDS_INBOX_POLL_INTERVAL_MS || 300000);
  return Number.isFinite(configured) && configured >= 60000 ? configured : 300000;
}

function trendReviewPath(id) {
  const safeId = String(id || '').replace(/[^A-Za-z0-9_-]/g, '');
  return path.join(reviewQueueRoot, 'trends', `${safeId}.json`);
}

function trendApprovalEmbed(draft, { preview = true } = {}) {
  const embed = {
    color: 0x2f80ed,
    title: `${String(draft.league || '').toUpperCase()} Trends`,
    description: String(draft.body || '').slice(0, 4000) || 'No trend details were supplied.',
    timestamp: draft.received_at || new Date().toISOString()
  };
  if (preview) {
    embed.title += ' — Approval Preview';
    embed.fields = [
      { name: 'From', value: 'Kobe email', inline: true },
      { name: 'Destination after approval', value: draft.destination ? `<#${draft.destination}>` : 'Not configured', inline: true },
      { name: 'Subject', value: String(draft.subject || 'No subject').slice(0, 1024) }
    ];
    embed.footer = { text: 'Private preview — nothing posts until Kobe approves.' };
  }
  return embed;
}

function trendApprovalControls(id) {
  return [{ type: 1, components: [
    { type: 2, style: 1, label: 'Post Trends', custom_id: `trend-review:${id}:publish` },
    { type: 2, style: 2, label: 'Edit text', custom_id: `trend-review:${id}:edit` },
    { type: 2, style: 4, label: 'Reject', custom_id: `trend-review:${id}:reject` }
  ] }];
}

async function loadTrendReview(id) {
  if (!/^[A-Za-z0-9_-]+$/.test(String(id || ''))) return null;
  try {
    const packetPath = trendReviewPath(id);
    return { draft: JSON.parse(await fs.readFile(packetPath, 'utf8')), packetPath };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function acknowledgeTrendDelivery(id) {
  if (!trendsInboxQueueUrl || !trendsInboxQueueSecret) return;
  const response = await auditedFetch(`${trendsInboxQueueUrl}/api/queue/trends/deliver`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${trendsInboxQueueSecret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id })
  }, {
    service: 'cloudflare-worker',
    endpointClass: '/api/queue/trends/deliver',
    callerComponent: 'bot/index',
    triggerType: 'trend_acknowledgement',
    workflowId: id
  });
  if (!response.ok) throw new Error(`Trend queue acknowledgement failed (${response.status}).`);
}

async function collectTrendEmails() {
  if (trendsInboxInProgress || !trendsInboxQueueUrl || !trendsInboxQueueSecret || !pickApprovalChannelId) return;
  trendsInboxInProgress = true;
  try {
    const response = await auditedFetch(`${trendsInboxQueueUrl}/api/queue/trends?limit=10`, {
      headers: { Authorization: `Bearer ${trendsInboxQueueSecret}` }
    }, {
      service: 'cloudflare-worker',
      endpointClass: '/api/queue/trends',
      callerComponent: 'bot/index',
      triggerType: 'scheduled_trend_poll'
    });
    if (!response.ok) throw new Error(`Trend inbox request failed (${response.status}).`);
    const { trends = [] } = await response.json();
    const approvalChannel = await approvedTextChannel(pickApprovalChannelId);
    for (const item of trends) {
      if (!item?.id || !['mlb', 'nfl'].includes(item.league)) continue;
      const existing = await loadTrendReview(item.id);
      if (existing) {
        await acknowledgeTrendDelivery(item.id);
        continue;
      }
      const destination = trendsChannelMap.get(item.league);
      if (!destination) {
        console.warn(`Skipping ${item.league.toUpperCase()} trend email ${item.id}: no destination in TRENDS_CHANNEL_MAP.`);
        continue;
      }
      const draft = {
        id: item.id, league: item.league, subject: item.subject, body: item.body,
        sender: item.sender, received_at: item.receivedAt, destination,
        status: 'PENDING_APPROVAL', created_at: new Date().toISOString()
      };
      const packetPath = trendReviewPath(item.id);
      await fs.mkdir(path.dirname(packetPath), { recursive: true });
      await fs.writeFile(packetPath, `${JSON.stringify(draft, null, 2)}\n`);
      try {
        const reviewMessage = await approvalChannel.send({
          embeds: [trendApprovalEmbed(draft)],
          components: trendApprovalControls(item.id)
        });
        draft.review_message_id = reviewMessage.id;
        await fs.writeFile(packetPath, `${JSON.stringify(draft, null, 2)}\n`);
      } catch (error) {
        await fs.unlink(packetPath).catch(() => {});
        throw error;
      }
      await acknowledgeTrendDelivery(item.id);
      console.log(`Created private ${item.league.toUpperCase()} Trends approval card from Kobe email ${item.id}.`);
    }
  } catch (error) {
    console.error('Kobe Trends inbox check failed:', error);
  } finally {
    trendsInboxInProgress = false;
  }
}

function startTrendInbox() {
  if (process.env.TRENDS_INBOX_ENABLED !== 'true') {
    console.log('Kobe email Trends inbox is disabled. Set TRENDS_INBOX_ENABLED=true after its one-time setup.');
    return;
  }
  if (!trendsInboxQueueUrl || !trendsInboxQueueSecret) {
    console.warn('Kobe email Trends inbox is enabled but its queue URL or secret is missing.');
    return;
  }
  trendsInboxTimer = setInterval(() => void collectTrendEmails(), trendsInboxPollIntervalMs());
  void collectTrendEmails();
  console.log(`Kobe email Trends inbox checks every ${Math.round(trendsInboxPollIntervalMs() / 60000)} minute(s).`);
}

function xMonitorStartAtMs() {
  const raw = process.env.X_MONITOR_START_AT?.trim();
  if (!raw) return null;

  const timestamp = Date.parse(raw);
  if (Number.isNaN(timestamp)) {
    console.warn('Ignoring invalid X_MONITOR_START_AT. Use an ISO time with timezone, for example 2026-08-27T07:00:00-07:00.');
    return null;
  }

  return timestamp;
}

function xMonitorStopAtMs() {
  const raw = process.env.X_MONITOR_STOP_AT?.trim();
  if (!raw) return null;

  const timestamp = Date.parse(raw);
  if (Number.isNaN(timestamp)) {
    console.warn('Ignoring invalid X_MONITOR_STOP_AT. Use an ISO time with timezone, for example 2026-08-27T18:00:00-07:00.');
    return null;
  }

  return timestamp;
}

function xMonitorDailyAt(now = new Date()) {
  const raw = datedTimeOverride({
    now,
    overrideDate: process.env.X_MONITOR_DAILY_START_OVERRIDE_DATE,
    overrideAt: process.env.X_MONITOR_DAILY_START_OVERRIDE_AT,
    recurringAt: process.env.X_MONITOR_DAILY_AT
  });
  if (!raw) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(raw)) {
    console.warn('Ignoring invalid X monitor daily start time. Use HH:MM in Arizona time, for example 10:00.');
    return null;
  }
  return raw;
}

function xMonitorDailyStopAt() {
  const raw = datedTimeOverride({
    overrideDate: process.env.X_MONITOR_DAILY_STOP_OVERRIDE_DATE,
    overrideAt: process.env.X_MONITOR_DAILY_STOP_OVERRIDE_AT,
    recurringAt: process.env.X_MONITOR_DAILY_STOP_AT || '15:00'
  });
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(raw)) {
    console.warn('Ignoring invalid X_MONITOR_DAILY_STOP_AT. Use HH:MM in Arizona time, for example 15:00.');
    return null;
  }
  return raw;
}

function arizonaDailyTimestampMs(time, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Phoenix',
    year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now);
  const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return new Date(`${values.year}-${values.month}-${values.day}T${time}:00-07:00`).getTime();
}

function xMonitorModelCallLimit(now = new Date()) {
  const raw = datedTimeOverride({ now,
    overrideDate: process.env.X_MONITOR_RECOVERY_DATE,
    overrideAt: process.env.X_MONITOR_RECOVERY_MAX_MODEL_CALLS,
    recurringAt: process.env.X_MONITOR_MAX_MODEL_CALLS_PER_RUN || process.env.X_MONITOR_MAX_CANDIDATES || '' });
  if (!raw) return null;
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1) {
    console.warn('Ignoring invalid X monitor model-call limit. Use a whole number of at least 1.');
    return null;
  }
  return limit;
}

function dailyFreePickLimit() {
  const raw = (process.env.MAX_DAILY_FREE_PICKS || process.env.X_MONITOR_MAX_APPROVED_FREE_PICKS || '').trim();
  if (!raw) return null;
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1) {
    console.warn('Ignoring the daily free-pick limit. Use a whole number of at least 1.');
    return null;
  }
  return limit;
}

async function publishedFreePickCount() {
  if (!freePickChannelId) return 0;
  const rows = await readPickLog();
  const direct = rows.filter((row) => (
    row.operating_date === pacificOperatingDate()
    && isPublishedRow(row)
    && String(row.post_reference || '').match(/^https:\/\/discord\.com\/channels\/\d+\/(\d+)\/\d+$/)?.[1] === freePickChannelId
  )).length;
  return direct + await countMirrorClaims(writeupFreeMirrorRoot, pacificOperatingDate());
}

async function enforceDailyFreePickLimit() {
  const limit = dailyFreePickLimit();
  if (limit === null) return;
  const published = await publishedFreePickCount();
  if (published >= limit) {
    throw new Error(`The daily free-pick limit of ${limit} has already been reached. No additional free pick was published.`);
  }
}

function stopXMonitor(reason) {
  if (xMonitorIntervalTimer) {
    clearInterval(xMonitorIntervalTimer);
    xMonitorIntervalTimer = null;
  }
  if (xMonitorStopTimer) {
    clearTimeout(xMonitorStopTimer);
    xMonitorStopTimer = null;
  }
  console.log(`X monitoring stopped: ${reason}`);
  const dailyAt = xMonitorDailyAt();
  if (dailyAt && process.env.X_MONITOR_ENABLED === 'true' && !xMonitorDailyTimer) {
    const nextStart = nextArizonaDailyStartMs(dailyAt);
    xMonitorDailyTimer = setTimeout(() => {
      xMonitorDailyTimer = null;
      void beginDailyXMonitor();
    }, Math.max(0, nextStart - Date.now()));
    console.log(`X monitoring will resume at ${new Date(nextStart).toISOString()} for the next daily window.`);
  }
}

async function beginDailyXMonitor() {
  const dailyAt = xMonitorDailyAt();
  if (!dailyAt || process.env.X_MONITOR_ENABLED !== 'true') return;
  const firstStartAt = xMonitorStartAtMs();
  if (firstStartAt !== null && Date.now() < firstStartAt) {
    xMonitorDailyTimer = setTimeout(() => {
      xMonitorDailyTimer = null;
      void beginDailyXMonitor();
    }, firstStartAt - Date.now());
    console.log(`X monitoring is scheduled to begin at ${new Date(firstStartAt).toISOString()} before entering the daily ${dailyAt} Arizona schedule.`);
    return;
  }
  const startAt = nextArizonaDailyStartMs(dailyAt);
  const now = new Date();
  const todayParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Phoenix', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const currentTime = `${todayParts.find((part) => part.type === 'hour').value}:${todayParts.find((part) => part.type === 'minute').value}`;
  if (currentTime < dailyAt) {
    xMonitorDailyTimer = setTimeout(() => {
      xMonitorDailyTimer = null;
      void beginDailyXMonitor();
    }, startAt - now.getTime());
    console.log(`X monitoring is scheduled to begin at ${new Date(startAt).toISOString()} (${dailyAt} Arizona time).`);
    return;
  }
  const dailyStopAt = xMonitorDailyStopAt();
  if (dailyStopAt && currentTime >= dailyStopAt) {
    stopXMonitor(`today's daily cutoff of ${dailyStopAt} Arizona time has passed`);
    return;
  }
  const interval = xMonitorIntervalMs();
  // The free-pick publication cap does not govern private candidate intake.
  // Keep finding writeups for Kobe until the configured monitoring cutoff.
  console.log(`X monitoring enabled at ${currentTime} Arizona time: checking every ${Math.round(interval / 60000)} minute(s) until the daily cutoff.`);
  void collectXSafely();
  xMonitorIntervalTimer = setInterval(() => void collectXSafely(), interval);
  if (dailyStopAt) {
    const stopAtMs = arizonaDailyTimestampMs(dailyStopAt);
    xMonitorStopTimer = setTimeout(() => stopXMonitor(`daily cutoff of ${dailyStopAt} Arizona time reached`), Math.max(0, stopAtMs - Date.now()));
    console.log(`X monitoring is scheduled to stop at ${new Date(stopAtMs).toISOString()} each day at the configured daily cutoff.`);
  }
}

let collectorHealthState = '';
async function reportCollectorHealth(result) {
  const { state, payload } = collectorHealthPayload(result);
  if (state === collectorHealthState) return;
  for (const channelId of new Set([pickApprovalChannelId, exclusivePickApprovalChannelId].filter(Boolean))) {
    const channel = await approvedTextChannel(channelId);
    const messages = await channel.messages.fetch({ limit: 100 });
    const previous = [...messages.values()].find(message => message.author.id === client.user.id
      && message.embeds?.[0]?.footer?.text?.startsWith(COLLECTOR_HEALTH_MARKER));
    if (previous) await previous.edit(payload);
    else if (state !== 'RECOVERED') await channel.send(payload);
  }
  console.log('Collector health receipt:', JSON.stringify({ state, ...result }));
  collectorHealthState = state;
}

async function collectXSafely() {
  if (xCollectionInProgress) {
    console.log('X collection is already running; skipped overlapping interval.');
    return;
  }

  xCollectionInProgress = true;
  try {
    // Collection is independent of review. New qualifying posts keep flowing
    // for the configured time window; Kobe's buttons control publication only.
    const modelCallLimit = xMonitorModelCallLimit();
    const result = await runCollector({ maxModelCalls: modelCallLimit ?? undefined });
    const recovery = await recoverHeldMonitoredXApprovals().catch(error => {
      console.error('Held X expert approval recovery failed:', error);
      return null;
    });
    if (recovery && (recovery.sent || recovery.skipped)) {
      console.log('Held X expert approval recovery:', JSON.stringify(recovery));
    }
    await consolidatePendingMonitoredApprovals();
    await reportCollectorHealth(result).catch(error => console.error('Collector health alert failed:', error.message));
    if (modelCallLimit !== null && result.deferred > 0) {
      console.log(`Deferred ${result.deferred} candidate(s) after using ${result.modelCalls}/${modelCallLimit} OpenAI extraction call(s); they remain eligible for the next interval.`);
    }
  } catch (error) {
    console.error(`X collection failed: ${error instanceof Error ? error.message : error}`);
    await reportCollectorHealth({ failedSources: 1, created: 0 }).catch(alertError => console.error('Collector health alert failed:', alertError.message));
  } finally {
    xCollectionInProgress = false;
  }
}

function startXMonitor() {
  if (process.env.X_MONITOR_ENABLED !== 'true') {
    console.log('X monitoring is disabled. Set X_MONITOR_ENABLED=true only when Kobe authorizes the launch.');
    return;
  }

  if (xMonitorDailyAt()) {
    void beginDailyXMonitor();
    return;
  }

  const beginMonitoring = () => {
    const stopAtMs = xMonitorStopAtMs();
    if (stopAtMs !== null && stopAtMs <= Date.now()) {
      stopXMonitor(`scheduled stop time ${new Date(stopAtMs).toISOString()} has already passed`);
      return;
    }
    const interval = xMonitorIntervalMs();
    const modelCallLimit = xMonitorModelCallLimit();
    const stoppingRule = modelCallLimit === null ? ''
      : ` (safety cap: ${modelCallLimit} OpenAI extraction calls per collection run)`;
    console.log(`X monitoring enabled: checking approved sources every ${Math.round(interval / 60000)} minute(s)${stoppingRule}.`);
    void collectXSafely();
    xMonitorIntervalTimer = setInterval(() => void collectXSafely(), interval);
    if (stopAtMs !== null) {
      console.log(`X monitoring is scheduled to stop at ${new Date(stopAtMs).toISOString()}.`);
      xMonitorStopTimer = setTimeout(() => {
        stopXMonitor(`scheduled stop time ${new Date(stopAtMs).toISOString()} reached`);
      }, stopAtMs - Date.now());
    }
  };

  const startAtMs = xMonitorStartAtMs();
  const delayMs = startAtMs === null ? 0 : startAtMs - Date.now();
  if (delayMs <= 0) {
    beginMonitoring();
    return;
  }

  console.log(`X monitoring is scheduled to begin at ${new Date(startAtMs).toISOString()}.`);
  setTimeout(beginMonitoring, delayMs);
}

async function hubStatusText() {
  const paused = await pickWorkflowPaused();
  const date = pacificOperatingDate();
  const rows = await readPickLog();
  const freeToday = freePickChannelId
    ? freePickRecapRows(rows, date, freePickChannelId).filter((row) => row.status === 'PUBLISHED').length
    : 0;
  const limit = dailyFreePickLimit();
  const pendingFree = freePickChannelId
    ? freePickRecapRows(rows, date, freePickChannelId).filter((row) => resultFor(row) === 'PENDING').length
    : 0;
  const xEnabled = process.env.X_MONITOR_ENABLED === 'true';
  const monitorState = !xEnabled ? 'off' : (xMonitorIntervalTimer ? 'running' : 'scheduled / stopped for the current window');
  const durableLog = pickLogPath().startsWith('/var/data/') ? 'configured' : 'not using /var/data';
  const emailConfigured = Boolean(recapNotificationQueueUrl && recapNotificationQueueSecret && recapNotificationRecipient);
  const auditState = auditConfigured()
    ? (process.env.AUDIT_DATABASE_REQUIRED === 'true' ? 'required and connected at startup' : 'connected; fail-closed mode is not enabled')
    : 'not configured — CSV/JSON only';
  return [
    `**Workflow:** ${paused ? 'paused — no posts can publish' : 'ready'}`,
    `**X monitor:** ${monitorState}`,
    `**Free picks today:** ${freeToday}${limit === null ? '' : ` / ${limit}`}`,
    `**Pending free results:** ${pendingFree}`,
    `**Pick log:** ${durableLog}`,
    `**Database audit:** ${auditState}`,
    `**Automatic grading:** ${process.env.AUTO_GRADE_FREE_PICKS === 'false' ? 'off' : 'on (ESPN)'}`,
    `**Automatic recap email:** ${freeRecapEnabled() && emailConfigured ? `on after ${freeRecapCloseAt()} Arizona time for every successfully published pick` : 'not configured'}`,
    `**Recap email:** ${emailConfigured ? 'connected' : 'not configured'}`
  ].join('\n');
}

function auditTimestamp(value) {
  if (!value) return 'unknown time';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

function auditTimelineText(timeline) {
  if (!timeline.configured) return 'The Postgres audit ledger is not configured. This deployment cannot provide a complete pick timeline.';
  if (!timeline.found) return 'No audited source post or Pick ID matched that identifier.';
  const lines = [
    `**Source:** @${timeline.source.source_handle} — ${timeline.source.post_url || timeline.source.external_post_id}`,
    `**Posted:** ${auditTimestamp(timeline.source.posted_at)}`,
    `**Extractions:** ${timeline.extractions.length} | **Candidates:** ${timeline.candidates.length} | **Approval cards:** ${timeline.approvals.length} | **Publications:** ${timeline.publications.length}`
  ];
  for (const run of timeline.extractions.slice(-3)) {
    const usage = [run.input_tokens === null ? null : `${run.input_tokens} in`, run.image_tokens === null ? null : `${run.image_tokens} image`, run.output_tokens === null ? null : `${run.output_tokens} out`].filter(Boolean).join(', ');
    const cost = run.estimated_cost_usd === null ? '' : `, est. $${Number(run.estimated_cost_usd).toFixed(6)}`;
    lines.push(`- ${auditTimestamp(run.started_at)} — extraction ${run.status} (${run.model}${usage ? `; ${usage}` : ''}${cost})`);
  }
  for (const event of timeline.events.slice(-10)) {
    const code = event.details?.rejection_code ? ` — ${event.details.rejection_code}` : '';
    lines.push(`- ${auditTimestamp(event.occurred_at)} — ${event.event_type}${event.candidate_key ? ` [${event.candidate_key}]` : ''}${code}`);
  }
  for (const publication of timeline.publications.slice(-3)) {
    lines.push(`- ${auditTimestamp(publication.published_at || publication.created_at)} — publication ${publication.status} [${publication.pick_id}]${publication.post_reference ? ` ${publication.post_reference}` : ''}`);
  }
  for (const grade of timeline.grades.slice(-3)) {
    lines.push(`- ${auditTimestamp(grade.created_at)} — grade ${grade.status}${grade.result ? ` ${grade.result}` : ''} [${grade.pick_id}]`);
  }
  return lines.join('\n').slice(0, 1950);
}

function isPublisher(interaction) {
  if (!interaction.inGuild()) return false;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  if (publisherRoleIds.size === 0) return false;
  return interaction.member.roles.cache.some((role) => publisherRoleIds.has(role.id));
}

function isAdministrator(interaction) {
  return interaction.inGuild() && interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
}

function isPickApprover(interaction) {
  if (!interaction.inGuild()) return false;
  return interaction.guild.ownerId === interaction.user.id || pickApproverUserIds.has(interaction.user.id);
}

async function approvedTextChannel(channelId) {
  if (!channelId) throw new Error('No destination is configured for this approval action.');
  if (!allowedChannelIds.has(channelId)) throw new Error('That destination is not allowlisted.');
  const channel = await client.channels.fetch(channelId);
  if (!channel?.isTextBased()) throw new Error('Configured destination is not a text channel.');
  return channel;
}

function normalizedSport(packet) {
  const sourceSport = `${packet.analysis?.extraction?.sport || ''} ${packet.analysis?.extraction?.league || ''}`.toLowerCase();
  if (/baseball|mlb/.test(sourceSport)) return 'baseball';
  if (/football|nfl|ncaaf/.test(sourceSport)) return 'football';
  if (/basketball|nba|wnba|ncaab/.test(sourceSport)) return 'basketball';
  if (/hockey|nhl/.test(sourceSport)) return 'hockey';
  if (/soccer|fifa|mls/.test(sourceSport)) return 'soccer';
  return null;
}

function discordPostReference(channel, message) {
  const guildId = message.guildId || channel.guildId;
  return guildId ? `https://discord.com/channels/${guildId}/${channel.id}/${message.id}` : '';
}

function firstExtractedUnits(packet) {
  const extraction = packet.analysis?.extraction || {};
  const firstPlay = Array.isArray(extraction.plays) && extraction.plays.length ? extraction.plays[0] : extraction;
  return firstPlay?.units || extraction.units || '';
}

function dailyPickOperatingDate(instant) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Phoenix', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date(instant));
  const value = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

async function syncApprovedPickToDailyQueue(entry) {
  const publisherUrl = process.env.DAILY_PICKS_QUEUE_URL || process.env.FREE_PICK_X_PUBLISH_URL;
  const secret = process.env.DAILY_PICKS_QUEUE_SECRET;
  if (!publisherUrl || !secret) {
    console.warn('Daily Picks bridge not configured; pick was published but was not queued for the email workflow.', { pickId: entry.pick_id });
    return;
  }
  const response = await auditedFetch(`${publisherUrl.replace(/\/$/, '')}/api/queue/daily-picks`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: entry.pick_id,
      operatingDate: dailyPickOperatingDate(entry.published_at || new Date().toISOString()),
      sport: entry.sport,
      event: entry.event,
      market: entry.market,
      selection: entry.selection,
      lineOdds: [entry.published_line, entry.published_odds_american].filter(Boolean).join(' '),
      units: entry.units_risked,
      reason: entry.notes || '',
      cta: 'Check the posted line and time before placing anything.',
      source: entry.source_name || 'Kobe submission',
      approvedAt: entry.approved_at || entry.published_at
    })
  }, {
    service: 'cloudflare-worker',
    endpointClass: '/api/queue/daily-picks',
    callerComponent: 'bot/index',
    triggerType: 'approved_pick_sync',
    workflowId: entry.pick_id,
    pickId: entry.pick_id
  });
  if (!response.ok) throw new Error(`Daily Picks bridge failed (${response.status}): ${await response.text()}`);
  console.log(`Daily Picks queue synced for ${entry.pick_id}.`);
}

async function postAndLogOfficialPick({ channel, payload, entry, packet = null }) {
  payload = freeOffer(payload, channel.id, freePickChannelId);
  entry = hydrateCanonicalPlayer(entry, packet);
  await recordPublicationAttempt(packet, { entry, payload });
  try {
    await appendOrRetryPermissionFailedPick(entry);
  } catch (error) {
    await recordPublicationResult(packet, { pickId: entry.pick_id, status: 'LOG_FAILED', errorDetail: error instanceof Error ? error.message : String(error) });
    throw error;
  }

  let message;
  try {
    message = await channel.send(payload);
  } catch (error) {
    const errorDetail = error instanceof Error ? error.message : String(error);
    await updateOfficialPick(entry.pick_id, { status: 'POST_FAILED', notes: `Discord post failed: ${errorDetail}` });
    await recordPublicationResult(packet, { pickId: entry.pick_id, status: 'POST_FAILED', errorDetail });
    throw error;
  }

  const postReference = discordPostReference(channel, message);
  await updateOfficialPick(entry.pick_id, { post_reference: postReference, status: 'PUBLISHED' });
  try {
    await recordPublicationResult(packet, {
      pickId: entry.pick_id,
      channelId: channel.id,
      messageId: message.id,
      postReference,
      status: 'PUBLISHED'
    });
  } catch (error) {
    // The pre-publication database row is a durable outbox receipt. If the
    // final update fails after Discord accepts the post, preserve the real
    // public success and leave the PUBLISHING row available for reconciliation.
    console.error('Published pick needs audit reconciliation.', { pickId: entry.pick_id, message: error instanceof Error ? error.message : String(error) });
  }
  try {
    await syncApprovedPickToDailyQueue(entry);
  } catch (error) {
    console.error('Published pick was not synced to Daily Picks; retry is safe because the queue is idempotent.', { pickId: entry.pick_id, message: error instanceof Error ? error.message : String(error) });
  }
  if (dailyWriteupBoard && /writeups?/i.test(entry.destination || '')) {
    void dailyWriteupBoard.refresh()
      .then(receipt => console.log('Daily writeups board receipt:', JSON.stringify(receipt)))
      .catch(error => console.error('Daily writeups board needs attention:', error instanceof Error ? error.message : String(error)));
  }
  if (freeWriteupBoard && /writeups?/i.test(entry.destination || '')) {
    void freeWriteupBoard.refresh()
      .then(receipt => console.log('Free writeups preview receipt:', JSON.stringify(receipt)))
      .catch(error => console.error('Free writeups preview needs attention:', error instanceof Error ? error.message : String(error)));
  }
  if (vipExpertList && channel.id === expertPicksChannelId) {
    void vipExpertList.refresh()
      .then(receipt => console.log('VIP expert list receipt:', JSON.stringify(receipt)))
      .catch(error => console.error('VIP expert list needs attention:', error instanceof Error ? error.message : String(error)));
  }
  if (refreshExpertPulse && channel.id === expertPicksChannelId) {
    void refreshExpertPulse().catch((error) => console.error('VIP expert pulse needs attention:', error.message));
  }
  return message;
}

function approvalOutcomeEmbed(message, { channel, postReference, rejected = false }) {
  const prior = message?.embeds?.[0]?.toJSON?.() || {};
  const outcome = rejected
    ? '❌ **Rejected** — no member-facing post was made.'
    : `✅ **Posted to #${channel.name || channel.id}** — [View official post](${postReference})`;
  const description = [prior.description || '', '', outcome].join('\n').trim();
  return {
    ...prior,
    description: description.slice(0, 4096),
    footer: { text: rejected ? 'Kobe review completed — not published' : `Kobe approval completed — #${channel.name || channel.id}` }
  };
}

async function closeApprovalCard(interaction, outcome) {
  try {
    await interaction.message.edit({
      embeds: [approvalOutcomeEmbed(interaction.message, outcome)],
      components: []
    });
  } catch (error) {
    // The official post and canonical log remain authoritative. A cosmetic
    // receipt failure must never make a successful publication look failed.
    console.error('Could not add the approval-card receipt:', error);
    await recordDiscordPreResponseFailure({
      endpointClass: '/channels/{id}/messages/{id}',
      method: 'PATCH',
      callerComponent: 'bot/index',
      triggerType: 'approval_card_receipt',
      pickId: String(interaction.customId || '').split(':').at(-1) || null
    }, error).catch((auditError) => console.error('Unable to audit approval-card receipt failure:', auditError?.message || auditError));
  }
}

async function respondToInteractionFailure(interaction, content, context) {
  try {
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(content);
    } else {
      await interaction.reply({ ephemeral: true, content });
    }
  } catch (error) {
    // Discord interaction tokens expire. A stale button must not create an
    // unhandled rejection or restart the worker while X monitoring runs.
    const code = error?.code || error?.rawError?.code;
    await recordDiscordPreResponseFailure({
      endpointClass: '/interactions/{id}/{token}',
      method: 'POST',
      callerComponent: 'bot/index',
      triggerType: 'interaction_failure_receipt',
      pickId: String(interaction.customId || '').startsWith('source-review:')
        ? String(interaction.customId).split(':').at(-1)
        : null
    }, error).catch((auditError) => console.error('Unable to audit Discord interaction failure:', auditError?.message || auditError));
    if (code === 50027 || /Invalid Webhook Token|Unknown interaction/i.test(String(error))) {
      console.warn(`${context} could not be acknowledged because the Discord interaction token expired.`);
      return;
    }
    console.error(`${context} could not send its failure response:`, error);
  }
}

function sourceCardIdentity(message) {
  const embed = message?.embeds?.[0];
  const cardText = [
    embed?.title,
    embed?.description,
    ...(embed?.fields || []).flatMap((field) => [field.name, field.value])
  ].filter(Boolean).join('\n');
  const postUrl = cardText.match(/https:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/i);
  const handle = cardText.match(/\*\*Source:\*\*\s*@([A-Za-z0-9_]+)/i)?.[1]
    || cardText.match(/\*\*Posted by:\*\*[^\n]*\(@?([A-Za-z0-9_]+)\)/i)?.[1]
    || cardText.match(/@([A-Za-z0-9_]+)/)?.[1]
    || postUrl?.[1]
    || '';
  if (!handle || !postUrl) return null;
  return { handle, postId: postUrl[2], postUrl: postUrl[0] };
}

async function hydrateLegacyReviewPacket({ interaction, pickId }) {
  // Old bot cards can remain visible after an earlier non-persistent run. Only
  // recover a card authored by this bot in the configured private review room.
  if (!pickApprovalChannelId || interaction.channelId !== pickApprovalChannelId) return null;
  if (interaction.message?.author?.id !== client.user?.id) return null;
  const identity = sourceCardIdentity(interaction.message);
  if (!identity || !process.env.X_BEARER_TOKEN) return null;

  let sources;
  try {
    sources = JSON.parse(await fs.readFile(sourcesPath, 'utf8'));
  } catch (error) {
    console.error('Unable to read configured X sources while recovering an approval card:', error);
    return null;
  }
  const sourceConfig = sources.find((source) => source.handle?.toLowerCase() === identity.handle.toLowerCase());
  if (!sourceConfig) return null;

  const response = await auditedFetch(`https://api.x.com/2/tweets/${identity.postId}?tweet.fields=created_at,attachments,entities&expansions=attachments.media_keys&media.fields=url,preview_image_url,type`, {
    headers: { Authorization: `Bearer ${process.env.X_BEARER_TOKEN}` }
  }, {
    service: 'x',
    endpointClass: '/2/tweets/{id}',
    callerComponent: 'bot/index',
    triggerType: 'legacy_review_recovery',
    workflowId: pickId,
    pickId
  });
  if (!response.ok) {
    console.error(`Could not recover X approval card ${pickId}: X returned ${response.status}.`);
    return null;
  }
  const result = await response.json();
  const post = result.data;
  if (!post?.id) return null;
  const mediaByKey = Object.fromEntries((result.includes?.media || []).map((media) => [media.media_key, media.url || media.preview_image_url]));
  const date = /^\d{8}/.test(pickId)
    ? `${pickId.slice(0, 4)}-${pickId.slice(4, 6)}-${pickId.slice(6, 8)}`
    : pacificOperatingDate();
  const approvalNumber = Number(pickId.match(/^\d{8}-(\d+)-X$/)?.[1]) || 0;
  const packet = {
    pick_id: pickId,
    approval_number: approvalNumber,
    status: 'NEEDS_INFO',
    approval_ready: false,
    source: {
      platform: 'Twitter/X',
      handle: sourceConfig.handle,
      display_name: sourceConfig.display_name,
      monitoring_mode: sourceConfig.monitoring_mode || 'standard',
      post_id: post.id,
      post_url: identity.postUrl,
      posted_at: post.created_at,
      credit_line: sourceConfig.credit_line,
      reuse_permission: sourceConfig.reuse_permission,
      publish_mode: sourceConfig.publish_mode || 'writeup_review',
      text: post.text || '',
      media_urls: (post.attachments?.media_keys || []).map((key) => mediaByKey[key]).filter(Boolean)
    },
    approval: { approver: 'Kobe', decision: null, destination_sport: null, image_url: null, exact_final_copy: null, decided_at: null },
    analysis: { status: 'NOT_STARTED', detail: 'Recovering the source post for this older approval card.', extracted_at: null, model: null, source_only: true, extraction: null, draft_status: 'WAITING_FOR_INDEPENDENT_VERIFICATION' },
    created_at: new Date().toISOString(),
    recovered_from_discord_message_id: interaction.message.id
  };
  packet.analysis = await enrichPacket(packet);
  const directory = path.join(reviewQueueRoot, date);
  const packetPath = path.join(directory, `${pickId.replace(/-X$/, '')}.json`);
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(packetPath, `${JSON.stringify(packet, null, 2)}\n`);
  console.log(`Recovered legacy approval card ${pickId} from its original X post.`);
  return { packet, packetPath };
}

async function findReviewPacket(pickId, interaction) {
  if (!/^[A-Za-z0-9_-]+$/.test(pickId)) return null;

  // Collector-generated IDs encode their operating date and the packet file
  // uses the same ID without the trailing `-X`. Read that exact path first.
  // The fallback scan exists only for legacy/nonstandard cards. Without this
  // fast path, every button press reread every historical JSON packet on the
  // persistent disk before approval could continue.
  if (/^\d{8}-\d+-X$/.test(pickId)) {
    const date = `${pickId.slice(0, 4)}-${pickId.slice(4, 6)}-${pickId.slice(6, 8)}`;
    const packetPath = path.join(reviewQueueRoot, date, `${pickId.replace(/-X$/, '')}.json`);
    try {
      const packet = JSON.parse(await fs.readFile(packetPath, 'utf8'));
      if (packet.pick_id === pickId) return { packet, packetPath };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  let dates;
  try {
    dates = await fs.readdir(reviewQueueRoot, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return hydrateLegacyReviewPacket({ interaction, pickId });
    throw error;
  }
  for (const date of dates.filter((item) => item.isDirectory()).sort((a, b) => b.name.localeCompare(a.name))) {
    const directory = path.join(reviewQueueRoot, date.name);
    const files = await fs.readdir(directory);
    for (const file of files.filter((name) => name.endsWith('.json'))) {
      const packetPath = path.join(directory, file);
      const packet = JSON.parse(await fs.readFile(packetPath, 'utf8'));
      if (packet.pick_id === pickId) return { packet, packetPath };
    }
  }
  return hydrateLegacyReviewPacket({ interaction, pickId });
}

async function handleSourceEditButton(interaction) {
  const [, pickId] = interaction.customId.split(':');
  if (retiredTrendCardIds.has(pickId)) throw new Error('This trend card was retired and cannot become a writeup.');
  if (!isPickApprover(interaction)) throw new Error('Only Kobe can edit approval details.');
  const found = await findReviewPacket(pickId, interaction);
  if (!found || found.packet.approval?.decision || found.packet.discord_review_message_id !== interaction.message.id)
    throw new Error('This approval card is no longer editable.');
  if (isTrendOnlySource(found.packet)) throw new Error('This trend is not a writeup candidate. Reject this card.');
  if (isTermsOnlyMode(found.packet)) throw new Error('Exclusive terms have no writeup details to edit. Reject an incorrect wager.');
  const packet = found.packet;
  const details = sourceEvidence(packet).map((line) => `- ${line}`).join('\n');
  await interaction.showModal({
    custom_id: `source-edit:${pickId}:${String(packet.approval?.exact_final_copy_sha256 || 'none').slice(0, 20)}`,
    title: 'Edit writeup details',
    components: [{ type: 1, components: [{ type: 4, custom_id: 'details', label: 'Supporting facts only; one per line', style: 2,
      min_length: 20, max_length: 3000, required: true, value: details.slice(0, 3000) }] }]
  });
}

async function handleSourceEditSubmit(interaction) {
  await interaction.deferReply({ ephemeral: true });
  if (!isPickApprover(interaction)) throw new Error('Only Kobe can edit approval details.');
  const match = interaction.customId.match(/^source-edit:([A-Za-z0-9_-]+):([a-f0-9]{20}|none)$/);
  if (!match) throw new Error('Invalid edit request.');
  if (retiredTrendCardIds.has(match[1])) throw new Error('This trend card was retired and cannot become a writeup.');
  const found = await findReviewPacket(match[1], interaction);
  if (!found || found.packet.approval?.decision || isTermsOnlyMode(found.packet) || isTrendOnlySource(found.packet)) throw new Error('This approval is no longer editable.');
  const { packet, packetPath } = found;
  if (String(packet.approval?.exact_final_copy_sha256 || 'none').slice(0, 20) !== match[2])
    throw new Error('This edit is stale. Open Edit details from the latest card.');
  const lines = interaction.fields.getTextInputValue('details').split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-•]\s*/, '').trim()).filter(Boolean);
  if (lines.length < 4 || lines.length > 8) throw new Error('Keep 4–8 supporting facts, one per line. No wager terms were changed.');
  const draft = { ...packet, approval: { ...packet.approval, edited_evidence: lines } };
  if (sourceEvidence(draft).length !== lines.length)
    throw new Error('One or more details are not usable supporting facts. Remove copied picks, links, and promotional text.');
  const presentation = packet.source?.reuse_permission !== 'CONFIRMED' && packet.source?.publish_mode !== 'terms_only'
    && process.env.X_SOURCE_PUBLISHING_ENABLED !== 'true' ? independentWriteupPacket(draft) : draft;
  assertCompleteWriteup(presentation);
  const copy = writeupDescription(presentation);
  if (copy.length > 4000) throw new Error('The edited writeup is too long for one card.');
  draft.approval.exact_final_copy = copy;
  draft.approval.exact_final_copy_sha256 = approvalCopySha256(copy);
  draft.status = 'READY_FOR_APPROVAL';
  draft.approval_ready = true;
  presentation.approval = { ...draft.approval };
  const channel = await interaction.client.channels.fetch(interaction.channelId);
  const message = await channel.messages.fetch(packet.discord_review_message_id);
  const components = message.components.map((row) => {
    const data = row.toJSON();
    data.components = data.components.map((button) => ({ ...button, disabled: false }));
    return data;
  });
  await message.edit({ components: [] });
  await fs.writeFile(packetPath, `${JSON.stringify(draft, null, 2)}\n`);
  await message.edit({ embeds: [buildSourcePickApprovalEmbed(presentation, 'APPROVED PICK')], components });
  await interaction.editReply('Details updated on the private card. Player, prop, line, and odds stayed locked. Review the revised card before posting.');
}

async function handlePublishedWriteupEditButton(interaction) {
  if (!isPickApprover(interaction)) throw new Error('Only Kobe can edit a published writeup.');
  if (interaction.guildId !== process.env.DISCORD_GUILD_ID || !allowedChannelIds.has(interaction.channelId)
    || !/writeups?/i.test(interaction.channel?.name || '')) throw new Error('Use this on a published writeup in an approved writeups channel.');
  const message = interaction.targetMessage;
  if (message?.author?.id !== client.user?.id || message.embeds?.length !== 1 || !message.embeds[0].description)
    throw new Error('This is not a Kobe Bot writeup. The author can edit their own Discord message normally.');
  const description = message.embeds[0].description;
  const facts = description.split(/\r?\n/).filter((line) => /^- /.test(line)).join('\n');
  if (!facts) throw new Error('This post has no editable writeup facts.');
  const digest = approvalCopySha256(description).slice(0, 20);
  await interaction.showModal({
    custom_id: `writeup-edit:${interaction.channelId}:${message.id}:${digest}`,
    title: 'Edit published writeup facts',
    components: [{ type: 1, components: [{ type: 4, custom_id: 'facts',
      label: '4–8 verified facts, one per line', style: 2, required: true,
      min_length: 20, max_length: 3000, value: facts.slice(0, 3000) }] }]
  });
}

async function handlePublishedWriteupEditSubmit(interaction) {
  await interaction.deferReply({ ephemeral: true });
  if (!isPickApprover(interaction) || interaction.guildId !== process.env.DISCORD_GUILD_ID)
    throw new Error('Only Kobe can edit a published writeup.');
  const match = interaction.customId.match(/^writeup-edit:(\d+):(\d+):([a-f0-9]{20})$/);
  if (!match) throw new Error('Invalid writeup edit form.');
  const channel = await approvedTextChannel(match[1]);
  if (!/writeups?/i.test(channel.name || '')) throw new Error('This is not a writeups channel.');
  const message = await channel.messages.fetch(match[2]);
  if (message.author?.id !== client.user?.id || message.embeds?.length !== 1)
    throw new Error('The original bot writeup is no longer available.');
  const originalDescription = message.embeds[0].description || '';
  if (approvalCopySha256(originalDescription).slice(0, 20) !== match[3])
    throw new Error('This edit is stale. Reopen Edit writeup on the latest post.');
  const reference = discordPostReference(channel, message);
  const row = (await readPickLog()).find((entry) => entry.post_reference === reference);
  if (!row || !/writeups?/i.test(row.destination || '') || !['PUBLISHED', 'GRADED'].includes(row.status))
    throw new Error('This post is not a logged published writeup. No changes were made.');
  const packetPath = sourcePacketPath(reviewQueueRoot, row.pick_id);
  if (!packetPath) throw new Error('This writeup has no editable source packet.');
  const packet = JSON.parse(await fs.readFile(packetPath, 'utf8'));
  if (packet.pick_id !== row.pick_id || !['PAID_PUBLISHED', 'FREE_PUBLISHED'].includes(packet.approval?.decision)
    || isTermsOnlyMode(packet))
    throw new Error('The saved writeup and Discord post do not match. No changes were made.');
  const edit = revisePublishedWriteup(packet, originalDescription, interaction.fields.getTextInputValue('facts'), interaction.user.id);
  if (!edit.changed) {
    await interaction.editReply('No changes to save.');
    return;
  }
  const originalEmbed = message.embeds[0].toJSON();
  const mirror = await readMirror(writeupFreeMirrorRoot, row.pick_id);
  if (mirror?.status === 'CLAIMED') throw new Error('A free-play share is still being reconciled. Edit after that receipt is resolved.');
  let freeMessage = null;
  let originalFreeEmbed = null;
  if (mirror?.status === 'PUBLISHED') {
    const match = String(mirror.freeReference || '').match(/^https:\/\/discord\.com\/channels\/\d+\/(\d+)\/(\d+)$/);
    if (!match || match[1] !== freePickChannelId) throw new Error('The free-play mirror receipt is invalid. No changes were made.');
    const freeChannel = await approvedTextChannel(match[1]);
    freeMessage = await freeChannel.messages.fetch(match[2]);
    if (freeMessage.author?.id !== client.user?.id || freeMessage.embeds?.[0]?.footer?.text !== mirrorMarker(row.pick_id)
      || freeMessage.embeds[0].description !== originalDescription)
      throw new Error('The free-play copy no longer matches this writeup. No changes were made.');
    originalFreeEmbed = freeMessage.embeds[0].toJSON();
  }
  await message.edit({ embeds: [{ ...originalEmbed, description: edit.copy }], allowedMentions: { parse: [] } });
  try {
    if (freeMessage) await freeMessage.edit({ embeds: [{ ...originalFreeEmbed, description: edit.copy }], allowedMentions: { parse: [] } });
    await fs.writeFile(packetPath, `${JSON.stringify(edit.packet, null, 2)}\n`);
  } catch (error) {
    try { await message.edit({ embeds: [originalEmbed], allowedMentions: { parse: [] } }); }
    catch (rollbackError) { console.error('Published writeup rollback needs attention:', row.pick_id, rollbackError); }
    if (freeMessage) {
      try { await freeMessage.edit({ embeds: [originalFreeEmbed], allowedMentions: { parse: [] } }); }
      catch (rollbackError) { console.error('Free-play writeup rollback needs attention:', row.pick_id, rollbackError); }
    }
    throw error;
  }
  try {
    await recordWorkflowEvent(edit.packet, { eventType: 'PUBLISHED_WRITEUP_EDITED', actorType: 'discord_user',
      actorId: interaction.user.id, beforeState: 'PUBLISHED', afterState: 'PUBLISHED',
      details: { pick_id: row.pick_id, post_reference: reference, old_sha256: edit.oldDigest,
        new_sha256: edit.packet.approval.exact_final_copy_sha256 } });
  } catch (error) { console.error('Published writeup edit audit needs attention:', row.pick_id, error); }
  await interaction.editReply(`Writeup updated in place: ${reference}. Pick, line, odds, and result were not changed.`);
}

async function handleShareWriteupToFree(interaction) {
  await interaction.deferReply({ ephemeral: true });
  if (!isPickApprover(interaction) || interaction.guildId !== process.env.DISCORD_GUILD_ID)
    throw new Error('Only Kobe can share an approved writeup to free plays.');
  if (!allowedChannelIds.has(interaction.channelId) || !/writeups?/i.test(interaction.channel?.name || ''))
    throw new Error('Choose a published post in an approved writeups channel.');
  const source = interaction.targetMessage;
  if (source?.author?.id !== client.user?.id || source.embeds?.length !== 1 || !source.embeds[0].description)
    throw new Error('Choose a Kobe Bot writeup. Kobe-authored messages can be copied using Discord.');
  const sourceChannel = await approvedTextChannel(interaction.channelId);
  const sourceReference = discordPostReference(sourceChannel, source);
  const row = (await readPickLog()).find((entry) => entry.post_reference === sourceReference);
  if (!row || !isPublishedRow(row) || !/writeups?/i.test(row.destination || ''))
    throw new Error('This post is not an approved, logged writeup. Nothing was shared.');
  const packetPath = sourcePacketPath(reviewQueueRoot, row.pick_id);
  if (!packetPath) throw new Error('The approved writeup record is unavailable. Nothing was shared.');
  const packet = JSON.parse(await fs.readFile(packetPath, 'utf8'));
  if (packet.pick_id !== row.pick_id || packet.approval?.decision !== 'PAID_PUBLISHED'
    || packet.approval.exact_final_copy !== source.embeds[0].description)
    throw new Error('The saved writeup and Discord post do not match. Nothing was shared.');
  assertFreePickEligible(packet);
  assertCompleteWriteup(packet);
  const timing = await upcomingEventStatus(packet);
  if (timing.status !== 'UPCOMING') throw new Error('This game is no longer verified as upcoming. Nothing was shared.');
  const freeChannel = await approvedTextChannel(freePickChannelId);
  if (freeChannel.id === sourceChannel.id) throw new Error('The free-play destination is the same as the source channel.');
  const existing = await readMirror(writeupFreeMirrorRoot, row.pick_id);
  if (existing?.status === 'PUBLISHED') {
    await interaction.editReply(`Already shared to free plays: ${existing.freeReference}`);
    return;
  }
  if (existing?.status === 'CLAIMED') {
    const recent = await freeChannel.messages.fetch({ limit: 100 });
    const recovered = recent.find((message) => message.author.id === client.user.id
      && message.embeds?.[0]?.footer?.text === mirrorMarker(row.pick_id));
    if (!recovered) throw new Error('A free-play share was started but its receipt is uncertain. Check the channel before retrying; the bot will not risk a duplicate.');
    existing.status = 'PUBLISHED';
    existing.freeReference = discordPostReference(freeChannel, recovered);
    existing.publishedAt = recovered.createdAt.toISOString();
    await saveMirror(writeupFreeMirrorRoot, existing);
    await interaction.editReply(`Already shared to free plays: ${existing.freeReference}`);
    return;
  }
  await enforceDailyFreePickLimit();
  const state = { pickId: row.pick_id, date: pacificOperatingDate(), status: 'CLAIMED',
    sourceReference, claimedAt: new Date().toISOString() };
  if (!await claimMirror(writeupFreeMirrorRoot, state))
    throw new Error('This share is already being processed. Check the free-play channel before retrying.');
  const embed = { ...source.embeds[0].toJSON(), color: 0x2B90D9,
    footer: { text: mirrorMarker(row.pick_id) } };
  const freeMessage = await freeChannel.send(freeOffer({ embeds: [embed], allowedMentions: { parse: [] } }, freeChannel.id, freePickChannelId));
  state.status = 'PUBLISHED';
  state.freeReference = discordPostReference(freeChannel, freeMessage);
  state.publishedAt = new Date().toISOString();
  await saveMirror(writeupFreeMirrorRoot, state);
  try {
    await recordWorkflowEvent(packet, { eventType: 'WRITEUP_SHARED_TO_FREE', actorType: 'discord_user',
      actorId: interaction.user.id, beforeState: 'PUBLISHED', afterState: 'PUBLISHED',
      details: { pick_id: row.pick_id, source_reference: sourceReference, free_reference: state.freeReference } });
  } catch (error) { console.error('Free writeup share audit needs attention:', row.pick_id, error); }
  await interaction.editReply(`Same approved play shared to free plays: ${state.freeReference}. One Pick ID and one grading record; no X post was requested.`);
}

const activeSourceReviewIds = new Set();

async function handleSourceReviewButton(interaction) {
  const [, pickId] = interaction.customId.split(':');
  // Discord requires the first response within three seconds. A duplicate
  // click must be acknowledged before waiting on the in-process card guard.
  await interaction.deferReply({ ephemeral: true });
  if (activeSourceReviewIds.has(pickId)) {
    await interaction.editReply('This approval card is already being processed. Wait for the first result before trying again.');
    return;
  }
  activeSourceReviewIds.add(pickId);
  try {
    await handleSourceReviewButtonUnlocked(interaction);
  } finally {
    activeSourceReviewIds.delete(pickId);
  }
}

async function handleSourceReviewButtonUnlocked(interaction) {
  const [, pickId, action] = interaction.customId.split(':');
  const startedAt = Date.now();
  const trace = (stage) => console.log(`[approval:${pickId}] ${stage} after ${Date.now() - startedAt}ms`);
  trace('interaction acknowledged');
  if (!isPickApprover(interaction)) {
    await interaction.editReply('Only Kobe can approve, route, or reject this source draft.');
    return;
  }
  if (!['free', 'paid', 'reject', 'prepare-free'].includes(action)) {
    await interaction.editReply('This review action is not recognized.');
    return;
  }
  if (retiredTrendCardIds.has(pickId)) {
    await interaction.editReply('This TrendsCenter stat card was retired. It cannot be posted as a pick.');
    return;
  }
  const found = await findReviewPacket(pickId, interaction);
  trace('review packet loaded');
  if (!found) {
    await interaction.editReply('The review packet is no longer available. Do not publish it; create a fresh draft.');
    return;
  }
  const { packet, packetPath } = found;
  if (isRetrospectivePropsList(packet.source?.text) && action !== 'reject') {
    await interaction.editReply('This is a historical prop list, not picks to place. It cannot be posted to members.');
    return;
  }
  if (packet.approval?.decision) {
    await interaction.editReply(`This draft was already marked ${packet.approval.decision.toLowerCase()}.`);
    return;
  }
  if (packet.test_only && action !== 'reject') {
    await interaction.editReply('This is a safety test card. Only Reject is enabled; no member-facing post can be made from it.');
    return;
  }
  if (isTrendOnlySource(packet) && action !== 'reject') {
    await interaction.editReply('This source is trend-only. The card cannot be posted as a free or paid writeup.');
    return;
  }

  if (action === 'prepare-free') {
    if (!isTermsOnlyMode(packet) || packet.discord_review_message_id !== interaction.message.id
      || interaction.channelId !== exclusivePickApprovalChannelId || interaction.message.author?.id !== client.user?.id)
      throw new Error('Choose the current exclusive approval card to prepare a Free Pick.');
    if (packet.source?.publish_mode === 'terms_only' && !exclusiveSourceIsCurrent(packet))
      throw new Error('This exclusive is not from today. Use a current card.');
    if (packet.approval?.free_prepared) {
      const preview = preparedFreePick(packet);
      const embed = buildSourcePickApprovalEmbed(preview, 'FREE PICK');
      embed.footer = { text: 'Free: independently researched writeup · VIP: original exclusive terms only' };
      await interaction.message.edit({ embeds: [embed], components: reviewButtons(pickId, {
        showEdit: false, freeLabel: 'Post full writeup to Free Picks',
        paidLabel: 'Post terms to #expert-picks'
      }), allowedMentions: { parse: [] } });
      await interaction.editReply('The prepared Free Pick preview is restored above. Review its exact facts, then choose a destination. Nothing was posted to members.');
      return;
    }
    await interaction.editReply('Checking the event and researching a full Free Pick breakdown. Nothing has been posted yet.');
    let deadline;
    const prepared = await Promise.race([
      prepareExclusiveFreePick(packet),
      new Promise((_, reject) => {
        deadline = setTimeout(() => reject(new Error('Free Pick research timed out. Nothing was posted; try again later.')), 45000);
      })
    ]).finally(() => clearTimeout(deadline));
    const latest = JSON.parse(await fs.readFile(packetPath, 'utf8'));
    if (latest.approval?.decision || latest.approval?.free_prepared
      || latest.discord_review_message_id !== packet.discord_review_message_id)
      throw new Error('This approval card changed during research. Reopen its latest state before choosing a destination.');
    const preview = preparedFreePick(prepared);
    const embed = buildSourcePickApprovalEmbed(preview, 'FREE PICK');
    embed.footer = { text: 'Free: independently researched writeup · VIP: original exclusive terms only' };
    await fs.writeFile(packetPath, `${JSON.stringify(prepared, null, 2)}\n`);
    await interaction.message.edit({ embeds: [embed], components: reviewButtons(pickId, {
      showEdit: false, freeLabel: 'Post full writeup to Free Picks',
      paidLabel: 'Post terms to #expert-picks'
    }), allowedMentions: { parse: [] } });
    trace('Free Pick preview updated');
    await interaction.editReply('The independently researched Free Pick is ready above. Review its exact facts, then choose Free Pick or VIP. Nothing was posted to members.');
    return;
  }

  const approval = packet.approval || {};
  approval.approver = interaction.user.id;
  approval.decided_at = new Date().toISOString();
  if (action === 'reject') {
    approval.decision = 'REJECTED';
    packet.status = 'REJECTED';
    packet.approval = approval;
    const claimed = await recordApprovalAction(packet, { action: 'reject', actorId: interaction.user.id, status: 'REJECTED' });
    if (!claimed) {
      await interaction.editReply('This approval was already handled. No new action was taken.');
      return;
    }
    await fs.writeFile(packetPath, `${JSON.stringify(packet, null, 2)}\n`);
    await closeApprovalCard(interaction, { rejected: true });
    await interaction.editReply('Rejected. No member-facing post was made.');
    return;
  }

  trace('workflow pause check started');
  if (await pickWorkflowPaused()) {
    trace('workflow paused or pause check unavailable');
    await interaction.editReply('The pick workflow is paused. No member-facing post was made.');
    return;
  }
  trace('workflow pause check passed');
  await interaction.editReply('Checking the game and publishing the selected pick. Please wait for the final receipt.');

  try {
    if (action === 'free' && isTermsOnlyMode(packet)
      && (packet.discord_review_message_id !== interaction.message.id
        || interaction.channelId !== exclusivePickApprovalChannelId
        || interaction.message.embeds?.[0]?.description !== packet.approval?.exact_final_copy))
      throw new Error('The visible Free Pick preview does not match the locked breakdown. No post was made.');
    const configuredTermsOnly = packet.source?.publish_mode === 'terms_only';
    const monitoredTerms = packet.source?.publish_mode === 'monitored_terms';
    const sourcePostingEnabled = process.env.X_SOURCE_PUBLISHING_ENABLED === 'true';
    const monitoringOnly = packet.source?.reuse_permission !== 'CONFIRMED' && !configuredTermsOnly && !monitoredTerms && !sourcePostingEnabled;
    const publicationPacket = action === 'free' && isTermsOnlyMode(packet)
      ? preparedFreePick(packet) : monitoringOnly ? independentWriteupPacket(packet) : packet;
    const termsOnly = isTermsOnlyMode(publicationPacket);
    assertPublishableExtraction(publicationPacket);
    if (!termsOnly && !isSupportedSportPick(publicationPacket)) {
      throw new Error('Only picks explicitly identified as a supported sport can be published.');
    }
    if (!termsOnly) {
      assertCompleteWriteup(publicationPacket);
      assertApprovalCopyMatches(publicationPacket);
    }
    trace('event verification started');
    if (configuredTermsOnly && !exclusiveSourceIsCurrent(publicationPacket)) {
      throw new Error('This exclusive source is not from today. Use a current card.');
    }
    if (configuredTermsOnly && publicationPacket.verification?.event_start
      && Date.parse(publicationPacket.verification.event_start) <= Date.now()) {
      throw new Error('This verified game has already started. Use a current card.');
    }
    const timing = termsOnly ? { status: 'UPCOMING', source: 'SOURCE_TERMS_OWNER_APPROVAL' }
      : await upcomingEventStatus(publicationPacket);
    trace(`event verification ${timing.status}`);
    if (timing.status !== 'UPCOMING') {
      throw new Error(timing.status === 'STARTED_OR_FINISHED'
        ? 'This game has already started, so this card cannot be published.'
        : timing.status === 'PLAYER_NOT_ON_EVENT_TEAM'
          ? timing.reason
          : 'This pick is not verified for an upcoming game scheduled today. Reject it and use a current card.');
    }
    const sport = normalizedSport(publicationPacket);
    if (action === 'free') {
      assertFreePickEligible(publicationPacket);
      await enforceDailyFreePickLimit();
    }
    const channel = action === 'free'
      ? await approvedTextChannel(freePickChannelId)
      : await approvedTextChannel(paidChannelIdForPacket(publicationPacket));
    const label = action === 'free' ? 'FREE PICK' : 'PAID PICK';
    const extraction = publicationPacket.analysis.extraction;
    const firstPlay = Array.isArray(extraction.plays) && extraction.plays.length ? extraction.plays[0] : extraction;
    const claimed = await recordApprovalAction(publicationPacket, {
      action,
      actorId: interaction.user.id,
      status: 'APPROVED_PENDING_PUBLICATION'
    });
    if (!claimed) {
      await interaction.editReply('This approval was already handled. No duplicate post was made.');
      return;
    }
    trace('approval audit recorded');
    const publishedMessage = await postAndLogOfficialPick({
      channel,
      payload: { embeds: [buildSourcePickEmbed(publicationPacket, label)] },
      packet: publicationPacket,
      entry: {
        pick_id: packet.pick_id,
        operating_date: pacificOperatingDate(),
        event: extraction.event || '',
        sport: extraction.sport || sport || '',
        league: extraction.league || '',
        market: firstPlay.market || extraction.market || '',
        selection: firstPlay.selection || extraction.selection || '',
        published_line: firstPlay.line || extraction.line || '',
        published_odds_american: firstPlay.odds_american || extraction.odds_american || '',
        units_risked: firstExtractedUnits(publicationPacket),
        source_name: sourceCapperName(publicationPacket),
        credit_text: packet.source.credit_line || '',
        approver: interaction.user.id,
        approved_at: approval.decided_at,
        published_by: client.user?.id || '',
        published_at: new Date().toISOString(),
        destination: `#${channel.name || channel.id}`,
        status: 'PUBLISHED',
        result: 'PENDING',
        notes: `Approved from public X source: ${packet.source.post_url || ''}`
      }
    });
    trace(`official Discord post and canonical log completed in #${channel.name || channel.id} (${channel.id})`);
    approval.decision = action === 'free' ? 'FREE_PUBLISHED' : 'PAID_PUBLISHED';
    approval.destination_sport = action === 'free' ? 'free' : sport;
    packet.status = 'PUBLISHED';
    packet.approval = approval;
    await fs.writeFile(packetPath, `${JSON.stringify(packet, null, 2)}\n`);
    if (action === 'free') await freePickDelivery.remember(publicationPacket);
    const postReference = discordPostReference(channel, publishedMessage);
    await closeApprovalCard(interaction, { channel, postReference });
    if (action === 'free') void freePickDelivery.run().catch(() => console.error('Free Pick delivery recovery needs attention.'));
    await interaction.editReply(`Published to ${channel}. [View official post](${postReference})${action === 'free' ? ' Website/X delivery is queued with automatic recovery; the delivery receipt confirms completion.' : ''}`);
    trace('interaction completed');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to complete this approval action.';
    console.error(`[approval:${pickId}] failed after ${Date.now() - startedAt}ms:`, message);
    await interaction.editReply(message);
  }
}

async function handleTrendReviewButton(interaction) {
  const [, id, action] = interaction.customId.split(':');
  if (!isPickApprover(interaction)) {
    throw new Error('Only Kobe can edit or decide a Trends sheet.');
  }
  if (interaction.guildId !== process.env.DISCORD_GUILD_ID || interaction.channelId !== pickApprovalChannelId)
    throw new Error('Use the private pick approval channel for Trends review.');
  if (!['publish', 'edit', 'reject'].includes(action)) throw new Error('This Trends action is not recognized.');
  const found = await loadTrendReview(id);
  if (!found) throw new Error('This Trends preview is no longer available. Send it from Kobe email again.');
  const { draft, packetPath } = found;
  if (draft.status !== 'PENDING_APPROVAL') throw new Error(`This Trends sheet was already ${String(draft.status || '').toLowerCase()}.`);
  if (draft.review_message_id && draft.review_message_id !== interaction.message.id) throw new Error('Use the latest Trends approval card.');
  if (action === 'edit') {
    const modal = new ModalBuilder().setCustomId(`trend-edit:${id}:${approvalCopySha256(draft.body).slice(0, 20)}:${interaction.message.id}`)
      .setTitle(`Edit ${String(draft.league).toUpperCase()} Trends`);
    const body = new TextInputBuilder().setCustomId('body').setLabel('Exact text to post after review')
      .setStyle(TextInputStyle.Paragraph).setRequired(true).setMinLength(20).setMaxLength(4000)
      .setValue(String(draft.body || '').slice(0, 4000));
    modal.addComponents(new ActionRowBuilder().addComponents(body));
    await interaction.showModal(modal);
    return;
  }
  await interaction.deferReply({ ephemeral: true });
  if (action === 'reject') {
    draft.status = 'REJECTED';
    draft.decided_at = new Date().toISOString();
    draft.approver = interaction.user.id;
    await fs.writeFile(packetPath, `${JSON.stringify(draft, null, 2)}\n`);
    await interaction.message.edit({ components: [] });
    await interaction.editReply('Rejected. No Trends post was made.');
    return;
  }
  try {
    const channel = await approvedTextChannel(draft.destination);
    const message = await channel.send({ embeds: [trendApprovalEmbed(draft, { preview: false })] });
    draft.status = 'PUBLISHED';
    draft.decided_at = new Date().toISOString();
    draft.approver = interaction.user.id;
    draft.post_reference = discordPostReference(channel, message);
    await fs.writeFile(packetPath, `${JSON.stringify(draft, null, 2)}\n`);
    await interaction.message.edit({ components: [] });
    await interaction.editReply(`Posted ${String(draft.league).toUpperCase()} Trends to ${channel}.`);
  } catch (error) {
    await interaction.editReply(error instanceof Error ? error.message : 'Unable to publish the approved Trends sheet.');
  }
}

async function handleTrendEditSubmit(interaction) {
  await interaction.deferReply({ ephemeral: true });
  if (!isPickApprover(interaction)) throw new Error('Only Kobe can edit a Trends sheet.');
  if (interaction.guildId !== process.env.DISCORD_GUILD_ID || interaction.channelId !== pickApprovalChannelId)
    throw new Error('Use the private pick approval channel for Trends editing.');
  const match = interaction.customId.match(/^trend-edit:([A-Za-z0-9_-]+):([a-f0-9]{20}):(\d+)$/);
  if (!match) throw new Error('Invalid Trends edit form.');
  const found = await loadTrendReview(match[1]);
  if (!found || found.draft.status !== 'PENDING_APPROVAL'
    || (found.draft.review_message_id && found.draft.review_message_id !== match[3])
    || approvalCopySha256(found.draft.body).slice(0, 20) !== match[2])
    throw new Error('This Trends edit is stale. Reopen Edit text on the latest card.');
  const body = interaction.fields.getTextInputValue('body').trim();
  if (body.length < 20 || body.length > 4000 || /@everyone|@here|<@/i.test(body))
    throw new Error('Keep the Trends text between 20 and 4,000 characters and remove Discord mentions.');
  const channel = await approvedTextChannel(interaction.channelId);
  const message = await channel.messages.fetch(match[3]);
  if (message.embeds?.[0]?.title !== `${String(found.draft.league).toUpperCase()} Trends — Approval Preview`)
    throw new Error('The Trends review message no longer matches this draft.');
  found.draft.body = body;
  found.draft.review_message_id = message.id;
  await fs.writeFile(found.packetPath, `${JSON.stringify(found.draft, null, 2)}\n`);
  await message.edit({ embeds: [trendApprovalEmbed(found.draft)], components: trendApprovalControls(found.draft.id), allowedMentions: { parse: [] } });
  await interaction.editReply('Trends text updated on the private preview. Review it there before posting.');
}

function canPostSupportInfo(interaction) {
  return interaction.inGuild() && (
    interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)
  );
}

function optionsFrom(interaction) {
  const attachment = interaction.options.getAttachment('image');
  return {
    pickNumber: interaction.options.getInteger('pick_number', true),
    sport: interaction.options.getString('sport', true),
    pick: interaction.options.getString('pick', true),
    event: interaction.options.getString('event', true),
    league: interaction.options.getString('league') || '',
    unitsRisked: interaction.options.getNumber('units_risked', true),
    publishedLine: interaction.options.getString('published_line', true),
    publishedOdds: interaction.options.getInteger('published_odds') ?? '',
    evidence: interaction.options.getString('evidence', true),
    confidence: interaction.options.getNumber('confidence', true),
    imageUrl: interaction.options.getString('image_url') || undefined,
    imageAttachmentUrl: attachment?.url,
    sourceUrl: interaction.options.getString('source_url') || undefined
  };
}

async function destinationFor(interaction, fallbackChannelId, sport = null) {
  const selected = interaction.options.getChannel('channel');
  const channelId = selected?.id || (sport ? sportChannelMap.get(sport) : undefined) || fallbackChannelId;
  if (!channelId) throw new Error('No destination configured. Set PUBLISH_CHANNEL_ID or select an allowed channel.');
  if (allowedChannelIds.size > 0 && !allowedChannelIds.has(channelId)) {
    throw new Error('That channel is not in ALLOWED_CHANNEL_IDS.');
  }
  const channel = selected || await client.channels.fetch(channelId);
  if (!channel?.isTextBased()) throw new Error('Configured destination is not a text channel.');
  return channel;
}

async function channelLabel(channelId, fallback) {
  if (!channelId) return fallback;
  try {
    const channel = await client.channels.fetch(channelId);
    return channel?.name ? `#${channel.name}` : fallback;
  } catch {
    return fallback;
  }
}

async function consolidatePendingMonitoredApprovals() {
  if (!exclusivePickApprovalChannelId) return;
  const directory = path.join(reviewQueueRoot, pacificClock().date);
  const channel = await client.channels.fetch(exclusivePickApprovalChannelId);
  if (!channel?.isTextBased() || !channel.messages) return;
  const paidLabel = `Post to ${await channelLabel(expertPicksChannelId, '#expert-picks')}`;
  return reconcileMonitoredApprovals({ directory, channel, paidLabel,
    recordRevision: recordApprovalCardRevision,
    recordSuperseded: recordApprovalCardSuperseded });
}

async function refreshPendingTermsOnlyApprovals() {
  if (!exclusivePickApprovalChannelId) return;
  const directory = path.join(reviewQueueRoot, pacificClock().date);
  let files;
  try {
    files = (await fs.readdir(directory)).filter((file) => file.endsWith('.json'));
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const approvalChannel = await client.channels.fetch(exclusivePickApprovalChannelId);
  if (!approvalChannel?.isTextBased() || !approvalChannel.messages) return;
  const paidLabel = `Post to ${await channelLabel(expertPicksChannelId, '#expert-picks')}`;
  let refreshed = 0;
  for (const file of files) {
    let packet;
    try {
      packet = JSON.parse(await fs.readFile(path.join(directory, file), 'utf8'));
    } catch {
      continue;
    }
    if (
      !isTermsOnlyMode(packet)
      || !packet.discord_review_message_id
      || packet.approval?.decision
    ) continue;
    try {
      const message = await approvalChannel.messages.fetch(packet.discord_review_message_id);
      try {
        assertPublishableExtraction(packet);
      } catch (error) {
        const retrospective = isRetrospectivePropsList(packet.source?.text);
        await message.edit({
          embeds: [{ color: 0xD74A49, description: retrospective
            ? 'Held — source post is a historical prop list, not an approved pick. No member post from this card.'
            : 'Held — incomplete source extraction. The wager selection must be verified from the original source before a new approval card is created.' }],
          components: []
        });
        packet.status = 'HELD_NOT_READY';
        packet.approval_ready = false;
        packet.hold_reason = error.message;
        await fs.writeFile(path.join(directory, file), `${JSON.stringify(packet, null, 2)}\n`);
        console.warn(`Held invalid expert-picks approval card ${packet.pick_id}: ${error.message}`);
        continue;
      }
      let preview = null;
      if (packet.approval?.free_prepared) {
        try { preview = preparedFreePick(packet); }
        catch (error) {
          packet.approval.free_prepared = false;
          packet.hold_reason = `Free Pick preparation invalid: ${error.message}`;
          await fs.writeFile(path.join(directory, file), `${JSON.stringify(packet, null, 2)}\n`);
        }
      }
      const embed = buildSourcePickApprovalEmbed(preview || packet, 'APPROVED PICK');
      if (preview) embed.footer = { text: 'Free: independently researched writeup · VIP: original exclusive terms only' };
      await message.edit({
        embeds: [embed],
        components: preview ? reviewButtons(packet.pick_id, {
          showEdit: false, freeLabel: 'Post full writeup to Free Picks', paidLabel: 'Post terms to #expert-picks'
        }) : reviewButtons(packet.pick_id, { paidOnly: true, prepareFree: true, paidLabel })
      });
      refreshed += 1;
    } catch (error) {
      if ((error.code === 10008 || error.rawError?.code === 10008 || error.status === 404)
        && !packet.approval?.decision) {
        // Discord definitively says the saved message is gone. Retire that
        // receipt before the collector rechecks the event and recreates only
        // a still-current private review card. Never retry an uncertain send.
        const missingMessageId = packet.discord_review_message_id;
        await recordApprovalCardMissing(packet, { channelId: approvalChannel.id,
          messageId: missingMessageId });
        packet.discord_review_message_id = null;
        packet.missing_approval_card_id = missingMessageId;
        packet.status = 'HELD_NOT_READY';
        packet.approval_ready = false;
        packet.approval ||= {};
        packet.approval.free_prepared = false;
        delete packet.approval.exact_final_copy;
        delete packet.approval.exact_final_copy_sha256;
        packet.hold_reason = 'The private approval card was deleted; awaiting a fresh event check.';
        await fs.writeFile(path.join(directory, file), `${JSON.stringify(packet, null, 2)}\n`);
        console.warn(`Missing expert-picks approval card ${packet.pick_id}; queued for current-event recovery.`);
        continue;
      }
      console.error(`Could not refresh expert-picks approval card ${packet.pick_id}:`, error);
    }
  }
  if (refreshed) console.log(`Refreshed ${refreshed} pending exclusive approval card(s).`);
}

async function refreshVisibleTermsOnlyApprovalControls() {
  if (!exclusivePickApprovalChannelId) return 0;
  const channel = await client.channels.fetch(exclusivePickApprovalChannelId);
  if (!channel?.isTextBased() || !channel.messages) return 0;
  const messages = await channel.messages.fetch({ limit: 100 });
  let refreshed = 0;
  for (const message of messages.values()) {
    const components = expertOnlyButtonsFromMessage(message.components);
    const ids = (message.components || []).flatMap(row => row.components || []).map(button => button.customId || button.custom_id);
    if (!components || ids.some(id => id?.endsWith(':free') || id?.endsWith(':prepare-free'))) continue;
    await message.edit({ components });
    refreshed += 1;
  }
  console.log(`Expert-picks approval control receipt: ${JSON.stringify({ scanned: messages.size, refreshed })}`);
  return refreshed;
}

async function refreshPendingDetailEditControls() {
  if (!pickApprovalChannelId) return 0;
  const channel = await approvedTextChannel(pickApprovalChannelId);
  const messages = await channel.messages.fetch({ limit: 100 });
  let refreshed = 0;
  for (const message of messages.values()) {
    if (message.author?.id !== client.user.id || message.components.length !== 1) continue;
    const row = message.components[0].toJSON();
    const buttons = row.components || [];
    const ids = buttons.map((button) => button.custom_id || '');
    const pickId = ids.find((id) => /^source-review:[A-Za-z0-9_-]+:paid$/.test(id))?.split(':')[1];
    const paid = buttons.find((button) => button.custom_id === `source-review:${pickId}:paid`);
    if (!pickId || !paid || !ids.includes(`source-review:${pickId}:free`)
      || !ids.includes(`source-review:${pickId}:reject`) || ids.includes(`source-review:${pickId}:edit`)) continue;
    buttons.splice(buttons.length - 1, 0, { type: 2, style: 2, label: 'Edit details',
      custom_id: `source-review:${pickId}:edit`, disabled: Boolean(paid.disabled) });
    await message.edit({ components: [row] });
    refreshed++;
  }
  return refreshed;
}

async function removeIncompleteWriteupApprovals() {
  if (!pickApprovalChannelId) return 0;
  const channel = await approvedTextChannel(pickApprovalChannelId);
  const directory = path.join(reviewQueueRoot, pacificClock().date);
  let files = [];
  try {
    files = (await fs.readdir(directory)).filter((file) => file.endsWith('.json'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  let removed = 0;
  for (const file of files) {
    const packetPath = path.join(directory, file);
    const packet = JSON.parse(await fs.readFile(packetPath, 'utf8'));
    if (!packet.discord_review_message_id || packet.approval?.decision || isTermsOnlyMode(packet)) continue;
    if (packet.approval_ready && sourceEvidence(packet).length >= 4) continue;
    const message = await channel.messages.fetch(packet.discord_review_message_id).catch(() => null);
    if (!message || message.author?.id !== client.user.id) continue;
    await message.delete();
    packet.discord_review_message_id = null;
    packet.status = 'HELD_NOT_READY';
    packet.approval_ready = false;
    packet.approval ||= {};
    delete packet.approval.exact_final_copy;
    delete packet.approval.exact_final_copy_sha256;
    await fs.writeFile(packetPath, `${JSON.stringify(packet, null, 2)}\n`);
    removed++;
  }
  // Older packets may no longer be on the current disk, but their bot-owned
  // incomplete cards can still be visible. Only these exact hold titles are
  // removed; completed review cards and member posts are left untouched.
  let before;
  for (let page = 0; page < 5; page++) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!batch.size) break;
    for (const message of batch.values()) {
      if (message.author?.id !== client.user.id) continue;
      const title = message.embeds?.[0]?.title || '';
      if (!/^WRITEUP (?:REVIEW|CANDIDATE(?:\s*[—-]\s*DETAILS NEEDED)?)$/i.test(title)) continue;
      await message.delete();
      removed++;
    }
    before = batch.last()?.id;
    if (batch.size < 100) break;
  }
  if (removed) console.log(`Removed ${removed} incomplete writeup approval card(s).`);
  return removed;
}

async function retireVisibleTrendCards() {
  if (!pickApprovalChannelId) return;
  const channel = await client.channels.fetch(pickApprovalChannelId);
  if (!channel?.messages) return;
  let before;
  for (let page = 0; page < 5; page += 1) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!batch.size) break;
    for (const message of batch.values()) {
      if (message.author?.id !== client.user?.id || !message.components?.length) continue;
      const cardText = message.embeds.map((embed) => `${embed.title || ''}\n${embed.description || ''}\n${embed.footer?.text || ''}`).join('\n');
      const pickId = [...retiredTrendCardIds].find((id) => cardText.includes(id));
      if (!pickId) continue;
      await message.edit({
        embeds: [{ title: 'TREND SOURCE — NOT A WRITEUP',
          description: 'This TrendsCenter stat was mistaken for a pick. It is retired and cannot be posted.',
          footer: { text: `Retired trend card ${pickId}` } }],
        components: []
      });
      console.log(`Retired visible trend approval card ${pickId}.`);
    }
    before = batch.last()?.id;
    if (batch.size < 100) break;
  }
}

async function refreshPendingResearchApprovals() {
  if (!pickApprovalChannelId) return;
  const date = pacificClock().date;
  const directory = path.join(reviewQueueRoot, date);
  let files;
  try {
    files = (await fs.readdir(directory)).filter((file) => file.endsWith('.json'));
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const approvalChannels = new Map();
  let refreshed = 0;
  for (const file of files) {
    const packetPath = path.join(directory, file);
    let packet;
    try {
      packet = JSON.parse(await fs.readFile(packetPath, 'utf8'));
    } catch {
      continue;
    }
    const channelId = approvalChannelIdForPacket(packet);
    if (!channelId) continue;
    if (!approvalChannels.has(channelId)) {
      approvalChannels.set(channelId, await client.channels.fetch(channelId).catch(() => null));
    }
    const approvalChannel = approvalChannels.get(channelId);
    if (!approvalChannel?.isTextBased() || !approvalChannel.messages) continue;
    if (isTrendOnlySource(packet) && packet.discord_review_message_id && !packet.approval?.decision) {
      try {
        const message = await approvalChannel.messages.fetch(packet.discord_review_message_id);
        const embed = message.embeds?.[0]?.toJSON?.() || {};
        await message.edit({
          embeds: [{ ...embed, title: 'TREND SOURCE — NOT A WRITEUP',
            description: 'This source supplies betting trends, not Kobe-approved plays. This card cannot be posted. Reject it to clear the queue.',
            footer: { text: `Held trend card ${packet.pick_id}` } }],
          components: reviewButtons(packet.pick_id, { testOnly: true,
            freeLabel: 'Not a free pick', paidLabel: 'Not a paid writeup' })
        });
        packet.status = 'HELD_TREND_ONLY';
        packet.approval_ready = false;
        packet.approval ||= {};
        delete packet.approval.exact_final_copy;
        delete packet.approval.exact_final_copy_sha256;
        await fs.writeFile(packetPath, `${JSON.stringify(packet, null, 2)}\n`);
        console.log(`Held trend-only approval card ${packet.pick_id}.`);
      } catch (error) {
        console.error(`Could not hold trend-only approval card ${packet.pick_id}:`, error);
      }
      continue;
    }
    const monitoringOnly = packet.source?.reuse_permission !== 'CONFIRMED'
      && !isTermsOnlyMode(packet)
      && process.env.X_SOURCE_PUBLISHING_ENABLED !== 'true';
    if (!monitoringOnly || !packet.discord_review_message_id || packet.approval?.decision) continue;
    const research = await fillMissingEvidence(packet);
    if (!research.complete) {
      console.log(`Could not refresh ${packet.pick_id} into the locked writeup format: ${research.reason || 'insufficient verified evidence'}.`);
      // A legacy split card may still display inherited evidence. Replace its
      // stale copy and disable publishing rather than leave unsafe buttons live.
      try {
        packet.approval ||= {};
        delete packet.approval.exact_final_copy;
        delete packet.approval.exact_final_copy_sha256;
        const presentationPacket = independentWriteupPacket(packet);
        const message = await approvalChannel.messages.fetch(packet.discord_review_message_id);
        const holdLabel = researchHoldLabel(research.reason);
        await message.edit({
          embeds: [buildSourcePickApprovalEmbed(presentationPacket, 'APPROVED PICK')],
          components: reviewButtons(packet.pick_id, { testOnly: true, freeLabel: holdLabel, paidLabel: holdLabel })
        });
        packet.status = 'RESEARCH_REQUIRED';
        packet.approval_ready = false;
        await fs.writeFile(packetPath, `${JSON.stringify(packet, null, 2)}\n`);
        await recordWorkflowEvent(packet, { eventType: 'APPROVAL_CARD_RESEARCH_HELD', beforeState: 'PENDING_APPROVAL', afterState: 'RESEARCH_REQUIRED', details: { reason: research.reason || 'insufficient verified evidence' } });
      } catch (error) {
        console.error(`Could not hold unsafe approval card ${packet.pick_id}:`, error);
      }
      continue;
    }
    const presentationPacket = independentWriteupPacket(packet);
    const exactFinalCopy = writeupDescription(presentationPacket);
    packet.approval = {
      ...(packet.approval || {}),
      exact_final_copy: exactFinalCopy,
      exact_final_copy_sha256: approvalCopySha256(exactFinalCopy)
    };
    presentationPacket.approval = { ...packet.approval };
    const paidChannelId = paidChannelIdForPacket(packet);
    const labels = {
      freeLabel: `Post to ${await channelLabel(freePickChannelId, '#daily-free-play')}`,
      paidLabel: `Post to ${await channelLabel(paidChannelId, '#paid-sport')}`
    };
    try {
      const message = await approvalChannel.messages.fetch(packet.discord_review_message_id);
      await message.edit({
        embeds: [buildSourcePickApprovalEmbed(presentationPacket, 'APPROVED PICK')],
        components: reviewButtons(packet.pick_id, labels)
      });
      packet.status = 'READY_FOR_APPROVAL';
      packet.approval_ready = true;
      await fs.writeFile(packetPath, `${JSON.stringify(packet, null, 2)}\n`);
      await recordWorkflowEvent(packet, {
        eventType: 'APPROVAL_CARD_RESEARCH_REFRESHED',
        beforeState: 'PENDING_APPROVAL',
        afterState: 'PENDING_APPROVAL',
        details: { evidence_count: sourceEvidence(presentationPacket).length, espn_calls: research.espnCalls }
      });
      refreshed += 1;
    } catch (error) {
      console.error(`Could not edit approval card ${packet.pick_id}:`, error);
    }
  }
  if (refreshed) console.log(`Refreshed ${refreshed} pending approval card(s) into the locked evidence format.`);
}

async function clarifyStartHereArbitrage(readyClient) {
  // Update the existing owner-requested welcome post in place, never create a duplicate.
  if (process.env.DISCORD_GUILD_ID !== '1215407647155683358') return;
  const channel = await readyClient.channels.fetch('1555363949606604971');
  if (!channel?.isTextBased() || !channel.messages?.fetch) return;
  const message = await channel.messages.fetch('1555365075894927412');
  if (message.author.id !== readyClient.user.id) return;
  const before = 'Open expert picks, write-ups, and arbitrage once access is active.';
  if (!message.content.includes(before)) return;
  const after = 'Open expert picks, write-ups, and betting arbitrage alerts once access is active.';
  await message.edit({ content: message.content.replace(before, after) });
  console.log('Start-here betting arbitrage wording updated in the existing post.');
}

async function holdGenericExclusiveApprovalCards() {
  let held = 0;
  for (const id of new Set([exclusivePickApprovalChannelId, process.env.HOCKEY_PICK_APPROVAL_CHANNEL_ID].filter(Boolean))) {
    const channel = await client.channels.fetch(id);
    if (!channel?.isTextBased() || channel.guildId !== process.env.DISCORD_GUILD_ID || !/approval/i.test(channel.name))
      throw new Error('Unexpected configured private approval channel.');
    const messages = await channel.messages.fetch({ limit: 100 });
    for (const message of messages.values()) {
      if (message.author.id !== client.user.id || !message.components.length) continue;
      const heading = String(message.embeds?.[0]?.description || '').split('\n')[0].replace(/\*/g, '').trim();
      if (!genericCapperHeading(heading)) continue;
      const reject = message.components.flatMap(row => row.toJSON().components).find(button => /^source-review:.*:reject$/.test(button.custom_id || ''));
      if (!reject) continue;
      await message.edit({ embeds: [{ ...message.embeds[0].toJSON(),
        footer: { text: 'HELD: odds board or unnamed play label; original capper required.' } }],
        components: [{ type: 1, components: [reject] }], allowedMentions: { parse: [] } });
      held++;
    }
  }
  console.log('Non-capper approval hold receipt:', JSON.stringify({ held }));
}

function trendsDashboardPayload() {
  const nba = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('trends-ui:search').setLabel('See today’s trend or search VIP').setStyle(ButtonStyle.Primary));
  return { components: [nba], allowedMentions: { parse: [] },
    content: '**trend search**\nfree gets one blind trend a day. vip gets full searches by dm. past hit rates don’t predict the next game.' };
}

let sportsKeysCache = { at: 0, keys: {} };
async function sportsKeyOptions() {
  if (Date.now() - sportsKeysCache.at < 60_000) return { env: process.env,
    remoteKeys: sportsKeysCache.keys,
    // A missing CFBD stat row does not prove a zero or a DNP. Until complete
    // participation is verified, a CFB L10 feed could overstate hit rates.
    providerReady: { cfb: sportsKeysCache.keys.CFBD_API_KEY === true,
      cbb: sportsKeysCache.keys.CFBD_API_KEY === true } };
  const base = (process.env.FREE_PICK_SITE_PUBLISH_URL ||
    'https://bettinghub-publisher.kobedirwin.workers.dev').replace(/\/$/, '');
  const lookups = [
    ['CFBD_API_KEY', '/api/trends/college/status', process.env.FREE_PICK_SITE_PUBLISH_SECRET],
    ...['nhl', 'mlb', 'epl', 'mls', 'ucl'].map(sport =>
      [`BDL_${sport.toUpperCase()}_API_KEY`, `/api/trends/bdl/${sport}/status`, trendsInboxQueueSecret])
  ];
  const keys = {};
  await Promise.all(lookups.map(async ([key, route, secret]) => {
    if (!secret) return;
    try {
      const response = await fetch(`${base}${route}`, { headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(5000) });
      if (response.ok) keys[key] = (await response.json()).keyConfigured === true;
    } catch (error) { console.warn(`Trends provider status unavailable: ${route}`, error.message); }
  }));
  sportsKeysCache = { at: Date.now(), keys };
  return { env: process.env, remoteKeys: keys,
    providerReady: { cfb: keys.CFBD_API_KEY === true, cbb: keys.CFBD_API_KEY === true } };
}

async function startPrivatePropFlow(interaction) {
  await interaction.deferReply({ flags: 64 });
  const vip = await hasVipAtSend({ interaction, client,
    guildId: process.env.DISCORD_GUILD_ID, roleIds: vipRoleIds() });
  if (!vip) {
    let sample;
    try {
      sample = await dailyPreview({
        root: reviewQueueRoot, readRows: readPickLog, guild: process.env.DISCORD_GUILD_ID,
        experts: [expertPicksChannelId, ...exclusiveRecapWorkflow.source_channel_ids],
        writeups: [...writeupChannelIds(), ...writeupRecapWorkflow.source_channel_ids]
      });
    } catch (error) { console.warn('Free trend preview held:', error.code || error.name); }
    return interaction.editReply({ content: previewCopy(sample), components: [], allowedMentions: { parse: [] } });
  }
  const state = await sportsControl.read(reviewQueueRoot);
  const keyOptions = await sportsKeyOptions();
  const leagues = sportsControl.enabledSports(state, keyOptions)
    .filter(sport => ['nba', 'nfl', 'cfb', 'cbb'].includes(sport))
    .map(sport => sport.toUpperCase());
  if (!leagues.length) {
    await interaction.editReply({ content: historicalNflEnabled('trends-nfl',state)
      ? 'live lines are off. use /trends-nfl in <#1571285899717771365> to compare up to 3 lines against completed games.'
      : 'no sports are available for search right now.' });
    return;
  }
  const session = bulkPanel.start({ ownerId: interaction.user.id,
    channelId: interaction.channelId, leagues });
  await interaction.editReply(bulkPanel.render(session));
}

async function sendTrendDmReport(interaction, messages) {
  // Recheck roles at delivery time. A panel opened before VIP expires must not
  // turn into a paid-data DM after the role has been removed.
  const hasVip = await hasVipAtSend({ interaction, client,
    guildId: process.env.DISCORD_GUILD_ID, roleIds: vipRoleIds() });
  if (!hasVip) {
    await interaction.editReply({
      content: UPGRADE_COPY,
      components: [], allowedMentions: { parse: [] }
    });
    return false;
  }
  try {
    for (const content of messages)
      await interaction.user.send({ content, allowedMentions: { parse: [] } });
    await interaction.editReply({ content: 'Sent to your DMs', components: [] });
    return true;
  } catch (error) {
    console.warn('Trends DM delivery unavailable:', error.code || error.message);
    await interaction.editReply({ content: 'Your DMs are closed, open them to get results', components: [] });
    return false;
  }
}

async function sendTrendDm(interaction, content) {
  return sendTrendDmReport(interaction, [content]);
}

function boardBlocks(board, sport) {
  if (!board.rows?.length) return 'No qualifying current props are available right now.';
  const blocks = board.rows.map(row => {
    // Omit short histories entirely from a multi-player board. The direct
    // search formatter returns a private no-result explanation instead.
    if (!Number.isInteger((row.analysis || row).l20?.sample) ||
        (row.analysis || row).l20.sample < MIN_OBSERVED_GAMES) return null;
    const abbr = sport === 'NBA' ? row.teamAbbr : row.roster?.team;
    const full = sport === 'NBA' ? row.team : require('./trends/nfl-auto').TEAM_NAMES[abbr];
    if (!abbr || !full) return null;
    return formatMemberResult({ player: row.player, teamAbbr: abbr,
      teamName: full.split(' ').at(-1), stat: row.stat.replaceAll('_', ' '),
      line: row.line, odds: row.odds, oddsSource: 'The Odds API',
      analysis: row.analysis || row });
  }).filter(Boolean);
  if (!blocks.length) return 'No verified team and current quote combination is available right now.';
  let content = '';
  for (const block of blocks) {
    const next = content ? `${content}\n\n${block}` : block;
    if (next.length > 1900) break;
    content = next;
  }
  return content || 'The current results exceed the DM size limit.';
}

async function deliverPropFlowResult(interaction, state, line) {
  if (!sportsControl.isEnabled(state.league?.toLowerCase(),
    await sportsControl.read(reviewQueueRoot), await sportsKeyOptions()))
    throw new Error('This sport’s data access ended. Run /prop again.');
  if (!Number.isFinite(line) || line < 0 || !state.lines?.some(row => row.value === String(line)))
    throw new Error('Custom line is not currently quoted for this player. Choose a listed line.');
  let content;
  if (state.league === 'NBA') {
    const result = await researchNba({ root: reviewQueueRoot, oddsKey: process.env.ODDS_API_KEY,
      bdlKey: process.env.BDL_NBA_API_KEY, team: state.team.name, player: state.player.label,
      stat: state.stat, side: 'over', line });
    content = nbaResult(result);
  } else {
    const market = await researchCurrentMarket({ root: reviewQueueRoot,
      apiKey: process.env.ODDS_API_KEY, sport: 'NFL', team: state.team.name,
      player: state.player.label, stat: state.stat, side: 'over', line });
    const season = require('./trends/nfl-auto').seasonFor(new Date());
    const history = await researchNflTrend({ player: state.player.label, stat: state.stat,
      side: 'over', line: market.line, season });
    content = nflResult({ history, market });
  }
  await sendTrendDm(interaction, content);
  propFlow.sessions.delete(state.id);
}

async function replyToLiveTrendSearch(interaction, query) {
  try {
    let content;
    let selectedLine;
    if (query.sport === 'NFL') {
      const market = await researchCurrentMarket(query);
      selectedLine = market.line;
      const today = new Date();
      const year = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric' }).format(today));
      const month = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'numeric' }).format(today));
      const history = await researchNflTrend({ player: query.player, stat: query.stat,
        side: 'over', line: market.line, season: month >= 7 ? year : year - 1 });
      content = nflResult({ history, market });
    } else {
      throw new Error('This sport is off in member search');
    }
    if (content.length > 1900) throw new Error('Research view exceeds Discord message limit');
    await sendTrendDm(interaction, content);
    try {
      await recordTrendSearch({ root: reviewQueueRoot, userId: interaction.user.id,
        query: { sport: query.sport, player: query.player, stat: query.stat,
          side: 'over', line: selectedLine } });
    } catch (error) { console.warn('Trends-tool live-search evidence unavailable:', error.message); }
  } catch (error) {
    console.warn('Trends-tool live search held:', error.message);
    await interaction.editReply(`Current prop research could not complete: ${error.message}. No pick was posted.`);
  }
}

async function refreshTrendsLauncher(readyClient) {
  const channel = await readyClient.channels.fetch('1571285899717771365');
  if (channel?.guildId !== process.env.DISCORD_GUILD_ID || !channel.isTextBased())
    throw new Error('Trends launcher is not a KBH text channel');
  const message = await channel.messages.fetch('1571413885947482226');
  if (message.author.id !== readyClient.user.id || !message.pinned)
    throw new Error('Existing Trends launcher is not bot-owned and pinned');
  const payload = trendsDashboardPayload();
  const currentButtons = message.components.flatMap(row => row.components.map(button => button.customId));
  const desiredButtons = payload.components.flatMap(row => row.components.map(button => button.data.custom_id));
  if (message.content !== payload.content || JSON.stringify(currentButtons) !== JSON.stringify(desiredButtons)) {
    await message.edit(payload);
    console.log('Updated existing pinned Trends launcher:', message.id);
  }
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`Logged in as ${readyClient.user.tag}`);
  if (process.env.KBH_EDITORIAL_ENABLED !== 'false') {
    const runEditorial = () => editorial.tick().catch(error => console.error('KBH editorial held:', error.message));
    void runEditorial();
    setInterval(runEditorial, 30 * 60 * 1000).unref();
  }
  startMemePublisher({query:auditQuery,client:readyClient});
  const runPrivateMemeBatch = async (run,report,day) => {
    if (!socialPostApprovalChannelId || socialPostApprovalChannelId === pickApprovalChannelId) throw new Error('Private social review channel is not configured.');
    const channel=await readyClient.channels.fetch(socialPostApprovalChannelId,{force:true});
    const vipRole=channel?.guild?.roles?.cache?.get(recapWorkflow.website_vip_role_id);
    if (!channel?.isTextBased() || channel.guildId!==process.env.DISCORD_GUILD_ID ||
        channel.permissionsFor(channel.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) ||
        (vipRole && channel.permissionsFor(vipRole)?.has(PermissionFlagsBits.ViewChannel))) throw new Error('Configured social review channel is not private.');
    return run({report,day,query:auditQuery,channel,submittedBy:readyClient.user.id});
  };
  instagramMemeDiscoveryTimer = startInstagramMemeDiscovery({ query:auditQuery,
    reviewBatch:(report,day)=>runPrivateMemeBatch(runMemeBatch,report,day),
    reviewTopup:(report,day)=>runPrivateMemeBatch(runMemeTopup,report,day) });
  if (truckWall.live(process.env)) {
    const guild=readyClient.guilds.cache.get(process.env.DISCORD_GUILD_ID);
    if (guild) {
      const permissions=truckWall.permissionReport(guild);
      if (!permissions.manageRoles||!permissions.manageChannels||!permissions.manageMessages||!permissions.canPlaceFourRoles||permissions.unmanageableTruckRoles.length) {
        console.error('Truck wall permission failure:',JSON.stringify(permissions));
        const adminChannel=readyClient.channels.cache.get(process.env.AUDIT_CHANNEL_ID);
        if(adminChannel) void adminChannel.send({content:`Truck wall setup held: Kobe Bot requires Manage Roles, Manage Channels, Manage Messages, and control of any existing truck roles. Current permissions: ${JSON.stringify(permissions)}`,allowedMentions:{parse:[]}}).catch(console.error);
      }
      // The road cron edits the pinned guide with the same verified spot as its daily card.
      const poll=()=>truckWall.deliverPending(guild)
        .catch(error=>console.error('Truck wall sync needs attention:',error.message));
      void poll();
      setInterval(()=>void poll(),5*60*1000);
    }
  }
  void runPrivateTrendsV2TestOnStart().catch(error =>
    console.error('Trends v2 private TEST held:', error.message));
  void runRankPreflightOnStart().catch(error =>
    console.error('Trends rank preflight held:', error.message));
  void refreshTrendsLauncher(readyClient)
    .catch(error => console.error('Pinned VIP Trends launcher needs attention:', error.message));
  try { await ensureWriteupRecapReviewChannel(); }
  catch (error) { console.error('Private writeup recap review channel needs attention:', error.message); }
  void Promise.all([prepareCalendarEducationCards(), prepareCalendarEditorialCards()])
    .then(async ([education, editorial]) => {
      console.log('Private education calendar draft receipts:', JSON.stringify(education));
      console.log('Private editorial calendar draft receipts:', JSON.stringify(editorial));
      await retireLegacyCalendarCards();
    })
    .catch(error => console.error('Private social calendar drafts need attention:', error.message));
  setInterval(() => void prepareCalendarEducationCards()
    .then(receipt => { if (receipt.prepared) console.log('Private education calendar draft receipts:', JSON.stringify(receipt)); })
    .catch(error => console.error('Private education calendar drafts need attention:', error.message)), 6 * 60 * 60 * 1000);
  setInterval(() => void prepareCalendarEditorialCards()
    .then(receipt => { if (receipt.prepared) console.log('Private editorial calendar draft receipts:', JSON.stringify(receipt)); })
    .catch(error => console.error('Private editorial calendar drafts need attention:', error.message)), 6 * 60 * 60 * 1000);
  void prepareDailyHighlightDraft().catch(error => console.error('Private daily highlight draft needs attention:', error.message));
  setInterval(() => void prepareDailyHighlightDraft()
    .catch(error => console.error('Private daily highlight draft needs attention:', error.message)), 60 * 60 * 1000);
  void clarifyStartHereArbitrage(readyClient).catch(error => console.error('Start-here wording update needs attention:', error.message));
  if (discordJoinAttribution) {
    const guild = process.env.DISCORD_GUILD_ID ? readyClient.guilds.cache.get(process.env.DISCORD_GUILD_ID) : null;
    if (!guild) console.error('Discord join attribution needs attention: DISCORD_GUILD_ID must identify a guild cached by this bot.');
    else void discordJoinAttribution.initialize(guild)
      .then((receipt) => console.log('Discord join attribution receipt:', JSON.stringify(receipt)))
      .catch((error) => console.error('Discord join attribution needs attention:', error.message));
  }
  // Independent boards/readers must not wait behind historical card research.
  startInjuryReports();
  startTelegramReader();
  try {
    const receipt = await recoverHeldMonitoredXApprovals();
    console.log('Held X expert approval recovery:', JSON.stringify(receipt));
  } catch (error) {
    console.error('Held X expert approval recovery failed:', error);
  }
  startXMonitor();
  startTrendsSchedule();
  startTrendInbox();
  startFreeRecapSchedule();
  startFreePickDelivery();
  startFreePickResultReplies();
  startFreePickResultsSync();
  startPublicResultsSync();
  startVipResultsSync();
  void startArbitragePaperTest().catch(error => console.error('Arbitrage paper test needs attention:', error.message));
  if (process.env.PRIVATE_EXCLUSIVE_IMPORT_FILE && process.env.PRIVATE_EXCLUSIVE_IMPORT_DATE) {
    void import('../scripts/import-manual-exclusives.mjs')
      .then(({ runManualExclusiveImport }) => runManualExclusiveImport({
        file: path.resolve(process.env.PRIVATE_EXCLUSIVE_IMPORT_FILE),
        date: process.env.PRIVATE_EXCLUSIVE_IMPORT_DATE,
        send: true
      }))
      .then(receipt => console.log('Private exclusive recovery import receipt:', JSON.stringify(receipt)))
      .catch(error => console.error('Private exclusive recovery import needs attention:', error.message));
  }
  try {
    const referralReceipt = await ensureReferralInfoCard();
    console.log('Referral information card receipt:', JSON.stringify(referralReceipt));
  } catch (error) {
    console.error('Referral information card needs attention:', error.message);
  }
  try {
    const announcementReceipt = await ensureCommunityReferralAnnouncement();
    console.log('Community referral announcement receipt:', JSON.stringify(announcementReceipt));
  } catch (error) {
    console.error('Community referral announcement needs attention:', error.message);
  }
  try {
    const trialNoticeReceipt = await ensureVipTrialNotice();
    console.log('VIP trial notice receipt:', JSON.stringify(trialNoticeReceipt));
  } catch (error) {
    console.error('VIP trial notice needs attention:', error.message);
  }
  require('./lib/daily-vip-sample').start(readyClient, freePickChannelId,
    path.join(path.dirname(pickLogPath()), 'daily-vip-sample'));
  if (dailyWriteupBoard) {
    void dailyWriteupBoard.refresh()
      .then(receipt => console.log('Daily writeups board receipt:', JSON.stringify(receipt)))
      .catch(error => console.error('Daily writeups board needs attention:', error.message));
    setInterval(() => void dailyWriteupBoard.refresh().catch(error => console.error('Daily writeups board needs attention:', error.message)), 60000);
  }
  try {
    const channel = await ensureFreeWriteupsChannel();
    let lastSitePreview = '';
    freeWriteupBoard = createFreeWriteupBoard({
      channelFor: () => Promise.resolve(channel),
      rowsFor: allWriteupRows,
      stateFile: path.join(path.dirname(pickLogPath()), 'free-writeups-board.json'),
      operatingDate: () => dailyPickOperatingDate(new Date()),
      syncSite: async (board) => {
        const secret = process.env.FREE_PICK_SITE_PUBLISH_SECRET;
        if (!secret) return;
        const serialized = JSON.stringify(board);
        if (serialized === lastSitePreview) return;
        const origin = (process.env.FREE_PICK_SITE_PUBLISH_URL || 'https://bettinghub-publisher.kobedirwin.workers.dev').replace(/\/$/, '');
        const response = await fetch(`${origin}/api/vip-preview/current`, {
          method: 'PUT',
          headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
          body: serialized,
          signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) console.error('VIP preview website sync needs attention:', response.status);
        else lastSitePreview = serialized;
      }
    });
    const receipt = await freeWriteupBoard.refresh();
    console.log('Free writeups preview receipt:', JSON.stringify({ ...receipt, channelId: channel.id }));
    setInterval(() => void freeWriteupBoard.refresh().catch(error => console.error('Free writeups preview needs attention:', error.message)), 60000);
  } catch (error) {
    console.error('Free writeups preview setup needs attention:', error.stack || error.message);
  }
  if (vipExpertList) {
    void vipExpertList.refresh()
      .then((receipt) => console.log('VIP expert list receipt:', JSON.stringify(receipt)))
      .catch((error) => console.error('VIP expert list needs attention:', error.message));
    setInterval(() => void vipExpertList.refresh()
      .then((receipt) => { if (receipt.status !== 'UNCHANGED') console.log('VIP expert list receipt:', JSON.stringify(receipt)); })
      .catch((error) => console.error('VIP expert list needs attention:', error.message)), 300000);
  }
  if (refreshExpertPulse) {
    void refreshExpertPulse()
      .then((receipt) => {
        if (receipt.status === 'VIP_HELD') console.error('VIP expert pulse needs attention:', receipt.reason);
        else console.log('VIP expert pulse receipt:', JSON.stringify(receipt));
      })
      .catch((error) => console.error('VIP expert pulse needs attention:', error.message));
    setInterval(() => void refreshExpertPulse()
      .then((receipt) => {
        if (receipt.status === 'VIP_HELD') console.error('VIP expert pulse needs attention:', receipt.reason);
        else if (receipt.status !== 'UNCHANGED') console.log('VIP expert pulse receipt:', JSON.stringify(receipt));
      })
      .catch((error) => console.error('VIP expert pulse needs attention:', error.message)), 300000);
  }
  try {
    await consolidatePendingMonitoredApprovals();
    await refreshPendingTermsOnlyApprovals();
    await refreshVisibleTermsOnlyApprovalControls();
    await holdGenericExclusiveApprovalCards();
  } catch (error) {
    console.error('Unable to refresh pending expert-picks approval cards:', error);
  }
  try {
    await retireVisibleTrendCards();
    await removeIncompleteWriteupApprovals();
    await refreshPendingResearchApprovals();
    await refreshPendingDetailEditControls();
  } catch (error) {
    console.error('Unable to refresh pending approval research:', error);
  }
  // The scheduled recap may already have run before a deploy. Refresh
  // yesterday's still-pending cards now so Kobe sees the current controls.
  void queueDiscordRecapApprovals(previousPacificOperatingDate())
    .catch((error) => console.error('Unable to refresh pending recap approval controls:', error));
});

client.on(Events.GuildMemberAdd, async (member) => {
  if (member.guild.id !== process.env.DISCORD_GUILD_ID) return;
  if (discordJoinAttribution) {
    try {
      const event = await discordJoinAttribution.joined(member);
      console.log('Discord join recorded:', JSON.stringify({
        status: event.properties.attribution_status,
        source: event.properties.source,
        campaign: event.properties.campaign
      }));
    } catch (error) {
      console.error('Discord join attribution write needs attention:', error.message);
    }
  }
  if (member.user.bot) return;
  if (process.env.WELCOME_FLOW_ENABLED === 'true') {
    try { console.log(`Free role on join ${member.id}:`, await syncFreeRole(member, { enabled: true })); }
    catch (error) { console.error(`Free role on join failed for ${member.id}: ${error.message}`); }
    return;
  }
  try {
    const paid = [...vipRoleIds()].some(id => member.roles.cache.has(id));
    await member.send(paid ? buildVipWelcome() : buildNewMemberDm());
  } catch (error) {
    console.warn(`Welcome DM blocked for ${member.id}: ${error.message}`);
  }
});

client.on(Events.GuildMemberUpdate, async (before, after) => {
  if (after.guild.id !== process.env.DISCORD_GUILD_ID || after.user.bot) return;
  if (process.env.WELCOME_FLOW_ENABLED === 'true') {
    try { await syncFreeRole(after, { enabled: true }); }
    catch (error) { console.error(`Free role update failed for ${after.id}: ${error.message}`); }
  }
  const roles = vipRoleIds();
  const gainedVip = [...roles].some(id => after.roles.cache.has(id)) && ![...roles].some(id => before.roles.cache.has(id));
  if (!gainedVip) return;
  if (process.env.WELCOME_FLOW_ENABLED === 'true') return;
  try { await after.send(buildVipWelcome()); }
  catch (error) { console.warn(`VIP welcome DM blocked for ${after.id}: ${error.message}`); }
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author?.bot) return;
  try {
    if (message.channelId === socialPostApprovalChannelId && process.env.KBH_EDITORIAL_ENABLED !== 'false') {
      await editorial.reply(message).catch(error => console.warn('KBH editorial review held:', error.message));
    }
    if (await relayMemberDm({ client, message, root: reviewQueueRoot })) return;
    await relayKobeReply({ client, message, root: reviewQueueRoot });
  } catch (error) {
    console.warn('Member inbox relay held:', error.message);
  }
});

async function registerCommandsOnStart() {
  if (process.env.AUTO_REGISTER_COMMANDS !== 'true') return;
  if (!process.env.DISCORD_APPLICATION_ID) {
    throw new Error('DISCORD_APPLICATION_ID is required when AUTO_REGISTER_COMMANDS=true.');
  }
  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  const restAudit = attachDiscordRestAudit(rest, {
    callerComponent: 'bot/index',
    triggerType: 'command_registration'
  });
  const route = process.env.DISCORD_GUILD_ID
    ? Routes.applicationGuildCommands(process.env.DISCORD_APPLICATION_ID, process.env.DISCORD_GUILD_ID)
    : Routes.applicationCommands(process.env.DISCORD_APPLICATION_ID);
  try {
    await rest.put(route, { body: commands });
  } finally {
    await restAudit.flush();
    restAudit.detach();
  }
  console.log(process.env.DISCORD_GUILD_ID ? 'Registered guild commands on startup.' : 'Registered global commands on startup.');
}

for(const [event,add] of [[Events.MessageReactionAdd,true],[Events.MessageReactionRemove,false]]){
  client.on(event,(reaction,user)=>void communityTools.react(reaction,user,add)
    .catch(()=>console.warn('Unable to synchronize sport alert preference')));
}
client.on(Events.InteractionCreate, async (interaction) => {
  if(await communityTools.handle(interaction,{root:reviewQueueRoot,query:auditQuery,vip:vipRoleIds(),records:communityRecords})
    .catch(()=>{console.warn('Community command unavailable');return true}))return;
  const highlightButton = interaction.isButton() ? parseDailyHighlightButton(interaction.customId) : null;
  if (highlightButton) {
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID || interaction.channelId !== socialPostApprovalChannelId
      || !calendarApproverIds.has(interaction.user.id)) {
      await interaction.reply({ content: 'Only Kobe or Zakai can decide this private draft.', flags: 64 });
      return;
    }
    await interaction.deferUpdate();
    try {
      const current = await interaction.channel.messages.fetch(interaction.message.id);
      if (current.author.id !== client.user.id
        || current.embeds?.[0]?.footer?.text !== `${DAILY_HIGHLIGHT_MARKER} ${highlightButton.date} ${highlightButton.digest}`
        || !current.components?.length) throw new Error('This daily highlight card is stale or already decided.');
      const decision = highlightButton.action === 'approve' ? `approved by <@${interaction.user.id}> for manual announcement` : `passed by <@${interaction.user.id}>`;
      await current.edit({ content: `Daily highlight ${decision}. Nothing was auto-posted.`, components: [], allowedMentions: { parse: [] } });
    } catch (error) { await interaction.followUp({ content: error.message, flags: 64 }); }
    return;
  }
  if (interaction.isChatInputCommand() && interaction.commandName === 'meme-review') {
    await interaction.deferReply({ flags:64 });
    try {
      if (interaction.guildId !== process.env.DISCORD_GUILD_ID || !calendarApproverIds.has(interaction.user.id))
        throw new Error('Only Kobe or Zakai can submit a private Reel review.');
      const channel = await client.channels.fetch(socialPostApprovalChannelId, {force:true});
      const vipRole = channel?.guild?.roles?.cache?.get(recapWorkflow.website_vip_role_id);
      if (!channel?.isTextBased() || channel.guildId !== process.env.DISCORD_GUILD_ID ||
          channel.permissionsFor(channel.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) ||
          (vipRole && channel.permissionsFor(vipRole)?.has(PermissionFlagsBits.ViewChannel)))
        throw new Error('Configured social approval channel is not private.');
      const attachment = interaction.options.getAttachment('video',true);
      const url = new URL(attachment.url);
      if (url.protocol !== 'https:' || !['cdn.discordapp.com','media.discordapp.net'].includes(url.hostname) ||
          attachment.contentType !== 'video/mp4' || attachment.size < 1 || attachment.size > 20 * 1024 * 1024)
        throw new Error('Attach an MP4 under 20 MB from Discord.');
      const response = await fetch(url, {redirect:'error',signal:AbortSignal.timeout(30000)});
      if (!response.ok || Number(response.headers.get('content-length') || 0) > 20 * 1024 * 1024)
        throw new Error('The attached video could not be fetched safely.');
      const video = Buffer.from(await response.arrayBuffer());
      if (!video.length || video.length > 20 * 1024 * 1024) throw new Error('The attached video exceeds 20 MB.');
      const result = await sendMemeReview({ channel, query:auditQuery, submittedBy:interaction.user.id,
        draft:{sourceId:interaction.options.getString('source_id',true),
          permalink:interaction.options.getString('source_url',true),
          caption:interaction.options.getString('caption',true),
          scheduledAt:interaction.options.getString('scheduled_at',true),video} });
      await interaction.editReply(result.status === 'duplicate'
        ? 'This source already has a review receipt. No duplicate card was sent.'
        : `Exact Reel sent for private review: https://discord.com/channels/${interaction.guildId}/${result.channelId}/${result.messageId}. No Instagram post was made.`);
    } catch (error) {
      await interaction.editReply(`Reel review held: ${error.message}. No Instagram post was made.`);
    }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('instagram-meme:')) {
    await interaction.deferReply({ flags:64 });
    try {
      const action = parseMemeReviewButton(interaction.customId);
      if (!action || interaction.guildId !== process.env.DISCORD_GUILD_ID ||
          interaction.channelId !== socialPostApprovalChannelId || !calendarApproverIds.has(interaction.user.id) ||
          interaction.message.author?.id !== client.user.id)
        throw new Error('Only Kobe or Zakai can decide a private Reel review.');
      const current = await interaction.channel.messages.fetch(interaction.message.id);
      if (current.embeds?.[0]?.footer?.text !== `KBH Instagram meme ${action.sourceId} ${action.digest}` ||
          !current.components.flatMap(row=>row.toJSON().components)
            .some(button=>button.custom_id===interaction.customId && button.disabled!==true))
        throw new Error('This review card is stale or already decided.');
      const result = await decideMemeReview({ query:auditQuery, ...action,
        channelId:interaction.channelId,messageId:current.id,actorId:interaction.user.id });
      if (!result) throw new Error('This review was already decided or its receipt changed.');
      await current.edit({components:current.components.map(row=>{
        const data=row.toJSON(); return {...data,components:data.components.map(button=>({...button,disabled:true}))};
      })});
      await interaction.editReply(action.action==='approve'
        ? process.env.INSTAGRAM_MEME_PUBLISH_ENABLED === 'true'
          ? 'Approval recorded. The exact video is queued for its stated time; late approvals are held. Check the receipt for the actual publishing result.'
          : 'Approval recorded for this exact video and caption. Instagram publishing is not connected yet; no Reel was posted.'
        : 'Reel rejected. Nothing was scheduled or posted.');
    } catch (error) { await interaction.editReply(`Reel decision held: ${error.message}.`); }
    return;
  }
  if (interaction.isChatInputCommand() && ['mytier','wallname','wallhide','wallshow','wallremove','truck-setup'].includes(interaction.commandName)) {
    await interaction.deferReply({flags:64});
    try {
      if (!truckWall.live(process.env)) throw new Error('The truck wall is not live yet.');
      if (interaction.commandName === 'truck-setup') {
        if (!isAdministrator(interaction) && !isPickApprover(interaction)) throw new Error('Staff only.');
        const result=await truckWall.setup(interaction.guild,{env:process.env,dryRun:false});
        await interaction.editReply(`Truck wall setup complete: ${JSON.stringify(result)}`);
      } else if (interaction.commandName === 'wallremove') {
        if (!isAdministrator(interaction) && !isPickApprover(interaction)) throw new Error('Staff only.');
        const user=interaction.options.getUser('user',true);
        const reason=interaction.options.getString('reason',true);
        await truckWall.api(process.env,'remove',{userId:user.id,reason});
        await interaction.editReply(`Removed ${user.id} from wall eligibility. Reason recorded.`);
      } else {
        const action=interaction.commandName==='mytier'?'get':interaction.commandName==='wallname'?'name':interaction.commandName==='wallhide'?'hide':'show';
        const result=await truckWall.api(process.env,'user',{userId:interaction.user.id,action,
          ...(action==='name'?{name:interaction.options.getString('name',true)}:{})});
        const next=result.count<1?1:result.count<3?3:result.count<10?10:result.count<25?25:null;
        await interaction.editReply(action==='get'?`Truck wall: ${result.count} qualified referral${result.count===1?'':'s'} · ${result.tier}${next?` · ${next-result.count} to next tier`:''}`:'Your wall preference is saved.');
      }
    } catch(error) { await interaction.editReply(`Truck wall: ${error.message}`); }
    return;
  }
  const trendsGuild = () => interaction.guildId === process.env.DISCORD_GUILD_ID;
  const trendsMember = () => interaction.guildId === process.env.DISCORD_GUILD_ID &&
    interaction.channelId === '1571285899717771365' &&
    (isAdministrator(interaction) || [...vipRoleIds()].some(id =>
      interaction.member?.roles?.cache?.has(id) || interaction.member?.roles?.includes?.(id)));
  const builderControls = () => [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('trends-ui:builder-add').setLabel('Add exact NBA prop')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('trends-ui:builder-view').setLabel('View my builder')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('trends-ui:builder-review').setLabel('Recheck all legs')
      .setStyle(ButtonStyle.Secondary)),
  new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('trends-ui:builder-remove').setLabel('Remove a leg')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('trends-ui:builder-clear').setLabel('Clear builder')
      .setStyle(ButtonStyle.Danger))];
  if (interaction.isChatInputCommand() && interaction.commandName === 'sports') {
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID) {
      await interaction.reply({ flags: 64, content: 'Use this in the KBH server.' }); return;
    }
    const state = await sportsControl.read(reviewQueueRoot);
    const roleIds = Array.isArray(interaction.member?.roles) ? interaction.member.roles :
      [...(interaction.member?.roles?.cache?.keys?.() || [])];
    if (!sportsControl.authorized({ userId: interaction.user.id,
      guildOwnerId: interaction.guild.ownerId, roleIds, adminRoleId: state.adminRoleId })) {
      await interaction.reply({ flags: 64, content: 'Only the server owner or chosen admin role can manage sports.' }); return;
    }
    await interaction.deferReply({ flags: 64 });
    const { flags, ...payload } = sportsControl.render(state, await sportsKeyOptions());
    await interaction.editReply(payload);
    return;
  }
  if ((interaction.isButton() || interaction.isRoleSelectMenu()) &&
      interaction.customId.startsWith('sports:')) {
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID) {
      await interaction.reply({ flags: 64, content: 'KBH server only.' }); return;
    }
    await interaction.deferUpdate();
    try {
      let state;
      if (interaction.customId === 'sports:admin-role') {
        ({ state } = await sportsControl.chooseAdminRole({ root: reviewQueueRoot,
          roleId: interaction.values?.[0], actorId: interaction.user.id,
          guildOwnerId: interaction.guild.ownerId }));
      } else if (interaction.customId.startsWith('sports:threshold:')) {
        const roleIds = Array.isArray(interaction.member?.roles) ? interaction.member.roles :
          [...(interaction.member?.roles?.cache?.keys?.() || [])];
        ({ state } = await sportsControl.changeThreshold({ root: reviewQueueRoot,
          threshold: Number(interaction.customId.split(':')[2]),
          actorId: interaction.user.id, guildOwnerId: interaction.guild.ownerId, roleIds }));
      } else {
        const [, sport, direction] = interaction.customId.split(':');
        const roleIds = Array.isArray(interaction.member?.roles) ? interaction.member.roles :
          [...(interaction.member?.roles?.cache?.keys?.() || [])];
        ({ state } = await sportsControl.changeSport({ root: reviewQueueRoot,
          sport, on: direction === 'on', actorId: interaction.user.id,
          guildOwnerId: interaction.guild.ownerId, roleIds,
          keyOptions: await sportsKeyOptions() }));
      }
      const { flags, ...payload } = sportsControl.render(state, await sportsKeyOptions());
      await interaction.editReply(payload);
    } catch (error) {
      await interaction.followUp({ flags: 64, content: error.message });
    }
    return;
  }
  // Keep the older research shortcut private too.
  if (interaction.commandName === 'preview-trends' && !trendsMember() &&
      !(trendsGuild() && (isAdministrator(interaction) || isPickApprover(interaction)))) {
    await interaction.reply({ flags:64, content:UPGRADE_COPY, allowedMentions:{parse:[]} });
    return;
  }
  // Expired members cannot navigate a previously issued paid search panel.
  if (trendsGuild() && /^(bulk|propflow):/.test(interaction.customId || '') &&
      ![...vipRoleIds()].some(id => interaction.member?.roles?.cache?.has(id) || interaction.member?.roles?.includes?.(id))) {
    await interaction.reply({ flags:64, content:UPGRADE_COPY, allowedMentions:{parse:[]} });
    return;
  }
  // Legacy command and pinned-button paths obey the same runtime switches as
  // the new dropdown. An off sport cannot make provider calls through an old UI.
  let requestedTrendSport = null;
  if (interaction.isChatInputCommand()) {
    const name = interaction.commandName;
    if (['trends-nba', 'trends-board', 'trends-player', 'trends-team',
      'trends-builder', 'trends-combo'].includes(name)) requestedTrendSport = 'nba';
    else if (name === 'trends-nfl') requestedTrendSport = 'nfl';
    else if (['trends-live', 'trends-board-other', 'trends-research', 'trends-market',
      'player', 'matchup', 'ladder'].includes(name))
      requestedTrendSport = interaction.options.getString('sport')?.toLowerCase();
  } else if (interaction.isButton()) {
    if (/^trends-ui:board-(NFL|NHL|MLB)$/.test(interaction.customId))
      requestedTrendSport = interaction.customId.split('-').at(-1).toLowerCase();
    else if (/^trends-ui:(board|recent|builder-)/.test(interaction.customId)) requestedTrendSport = 'nba';
  } else if (interaction.isModalSubmit()) {
    if (interaction.customId === 'trends-ui-search-other')
      requestedTrendSport = interaction.fields.getTextInputValue('sport').trim().toLowerCase();
    else if (interaction.customId.startsWith('trends-ui-board-other:'))
      requestedTrendSport = interaction.customId.split(':')[1].toLowerCase();
    else if (/^trends-ui-(search|board|builder-)/.test(interaction.customId)) requestedTrendSport = 'nba';
  }
  const trendControls = requestedTrendSport ? await sportsControl.read(reviewQueueRoot) : null;
  if (requestedTrendSport && !historicalNflEnabled(interaction.commandName, trendControls)
    && !sportsControl.isEnabled(requestedTrendSport, trendControls, await sportsKeyOptions())) {
    await interaction.reply({ flags: 64, content: 'That sport is off or its data provider is not ready.' });
    return;
  }
  if ((interaction.isButton() || interaction.isStringSelectMenu()) &&
      interaction.customId.startsWith('bulk:')) {
    if (!trendsGuild()) { await interaction.reply({ flags: 64, content: 'KBH server only.' }); return; }
    const [, id, action] = interaction.customId.split(':');
    let state;
    try { state = bulkPanel.get(id, interaction.user.id); }
    catch (error) { await interaction.reply({ flags: 64, content: error.message }); return; }
    if (state.channelId !== interaction.channelId) {
      await interaction.reply({ flags: 64, content: 'Open this search in its original channel.' }); return;
    }
    if (state.sport && !sportsControl.isEnabled(state.sport.toLowerCase(),
      await sportsControl.read(reviewQueueRoot), await sportsKeyOptions())) {
      bulkPanel.sessions.delete(id);
      await interaction.reply({ flags: 64,
        content: 'This sport’s data access ended. Run /prop again.' });
      return;
    }
    if (action === 'line') {
      await interaction.update({ content: 'Checking available quoted alt lines…', components: [] });
      await bulkPanel.loadLineChoices(state, { root: reviewQueueRoot,
        oddsKey: process.env.ODDS_API_KEY });
      state.controlMode = 'line';
      await interaction.editReply(bulkPanel.render(state));
      return;
    }
    if (action === 'line-choice') {
      const selected = interaction.values?.[0];
      if (selected === 'custom') {
        await interaction.showModal(new ModalBuilder().setCustomId(`bulk:${id}:line-modal`)
          .setTitle('Calculated research line')
          .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
            .setCustomId('line').setLabel('Custom number; blank for above 55%')
            .setStyle(TextInputStyle.Short).setRequired(false))));
      } else {
        if (selected === 'next') state.ladderPage =
          (state.ladderPage + 1) % Math.max(1, Math.ceil(state.ladderOptions.length / 21));
        else if (selected === 'all80') { state.line = null; state.controlMode = 'main'; }
        else if (selected === 'back') state.controlMode = 'main';
        else if (state.ladderOptions.some(row => row.value === selected)) {
          state.line = Number(selected); state.controlMode = 'main';
        } else { await interaction.reply({ flags: 64, content: 'That line is no longer available.' }); return; }
        await interaction.update(bulkPanel.render(state));
      }
      return;
    }
    if (action === 'submit') {
      await interaction.update({ content: 'Checking today’s completed-game logs…', components: [] });
      try {
        if (state.sport && !sportsControl.isEnabled(state.sport.toLowerCase(),
          await sportsControl.read(reviewQueueRoot), await sportsKeyOptions()))
          throw new Error('This sport was turned off. Start a new search.');
        const report = await researchBulk(state, { root: reviewQueueRoot,
          bdlKey: process.env.BDL_NBA_API_KEY, oddsKey: process.env.ODDS_API_KEY });
        await sendTrendDmReport(interaction, report.messages);
      } catch (error) {
        console.warn('Bulk Trends search held:', error.message);
        await interaction.editReply({ content: `Search unavailable: ${error.message}`, components: [] });
      } finally { bulkPanel.sessions.delete(id); }
      return;
    }
    try {
      if (action === 'window') state.window = { L5: 'L10', L10: 'L20', L20: 'L5' }[state.window];
      else if (action === 'team-page') state.teamPage =
        (state.teamPage + 1) % Math.max(1, Math.ceil(state.teams.length / 24));
      else if (action === 'player-page') state.playerPage =
        (state.playerPage + 1) % Math.max(1, Math.ceil(state.players.length / 24));
      else if (action === 'sport') {
        const sport = interaction.values?.[0];
        if (!state.leagues.includes(sport)) throw new Error('This sport is not enabled.');
        state.sport = sport;
        await interaction.update({ content: 'Loading today’s teams and rosters…', components: [] });
        await bulkPanel.loadTodayTeams(state, { oddsKey: process.env.ODDS_API_KEY,
          bdlKey: process.env.BDL_NBA_API_KEY,
          collegeBaseUrl: process.env.FREE_PICK_SITE_PUBLISH_URL ||
            'https://bettinghub-publisher.kobedirwin.workers.dev',
          collegeSecret: process.env.FREE_PICK_SITE_PUBLISH_SECRET });
        await bulkPanel.loadPlayers(state, { bdlKey: process.env.BDL_NBA_API_KEY,
          collegeBaseUrl: process.env.FREE_PICK_SITE_PUBLISH_URL ||
            'https://bettinghub-publisher.kobedirwin.workers.dev',
          collegeSecret: process.env.FREE_PICK_SITE_PUBLISH_SECRET });
        await interaction.editReply(bulkPanel.render(state));
        return;
      } else if (action === 'team') {
        state.selectedTeams = bulkPanel.mergePageSelection(state.selectedTeams,
          interaction.values, state.teams, state.teamPage);
        await interaction.update({ content: 'Loading selected active rosters…', components: [] });
        await bulkPanel.loadPlayers(state, { bdlKey: process.env.BDL_NBA_API_KEY,
          collegeBaseUrl: process.env.FREE_PICK_SITE_PUBLISH_URL ||
            'https://bettinghub-publisher.kobedirwin.workers.dev',
          collegeSecret: process.env.FREE_PICK_SITE_PUBLISH_SECRET });
        await interaction.editReply(bulkPanel.render(state));
        return;
      } else if (action === 'player') {
        state.selectedPlayers = bulkPanel.mergePageSelection(state.selectedPlayers,
          interaction.values, state.players, state.playerPage);
      } else if (action === 'stat') {
        state.selectedStats = interaction.values;
      } else throw new Error('Unknown search control.');
      await interaction.update(bulkPanel.render(state));
    } catch (error) {
      console.warn('Bulk Trends panel held:', error.message);
      if (interaction.replied || interaction.deferred)
        await interaction.editReply({ content: `Search unavailable: ${error.message}`, components: [] });
      else await interaction.reply({ flags: 64, content: `Search unavailable: ${error.message}` });
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('bulk:')) {
    if (!trendsGuild()) { await interaction.reply({ flags: 64, content: 'KBH server only.' }); return; }
    const [, id, action] = interaction.customId.split(':');
    try {
      const state = bulkPanel.get(id, interaction.user.id);
      if (action !== 'line-modal' || state.channelId !== interaction.channelId)
        throw new Error('This line control is no longer active.');
      const raw = interaction.fields.getTextInputValue('line').trim();
      const value = raw ? Number(raw) : null;
      if (raw && (!Number.isFinite(value) || value < 0 || value > 1000))
        throw new Error('Enter a valid nonnegative line up to 1000.');
      state.line = value;
      state.controlMode = 'main';
      await interaction.update(bulkPanel.render(state));
    } catch (error) { await interaction.reply({ flags: 64, content: error.message }); }
    return;
  }
  if ((interaction.isButton() || interaction.isStringSelectMenu()) &&
      interaction.customId.startsWith('propflow:')) {
    if (!trendsGuild()) {
      await interaction.reply({ flags: 64, content: 'Use Trends-tool in the KBH server.' });
      return;
    }
    const [, id, action, arg] = interaction.customId.split(':');
    let state;
    try { state = propFlow.get(id, interaction.user.id); }
    catch (error) { await interaction.reply({ flags: 64, content: error.message }); return; }
    if (state.channelId !== interaction.channelId) {
      await interaction.reply({ flags: 64, content: 'This search belongs in its original channel.' }); return;
    }
    if (state.league && !sportsControl.isEnabled(state.league.toLowerCase(),
      await sportsControl.read(reviewQueueRoot), { env: process.env })) {
      await interaction.reply({ flags: 64, content: 'This sport was turned off. Run /prop to start a new search.' });
      return;
    }
    if (action === 'find' || (action === 'line' && interaction.values?.[0] === 'custom')) {
      const custom = action === 'line';
      await interaction.showModal(new ModalBuilder().setCustomId(`propflow:${id}:${custom ? 'custom' : 'find-modal'}`)
        .setTitle(custom ? 'Enter quoted line' : 'Find active player')
        .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
          .setCustomId('value').setLabel(custom ? 'Exact quoted line' : 'Player name')
          .setStyle(TextInputStyle.Short).setRequired(true))));
      return;
    }
    if (action === 'page') {
      state.page = Number(arg);
      await interaction.update({ ...propFlow.render(state), allowedMentions: { parse: [] } });
      return;
    }
    if (action !== state.stage) {
      await interaction.reply({ flags: 64, content: 'This step is no longer active. Use the latest dropdown.' });
      return;
    }
    const selected = interaction.values?.[0];
    try {
      if (action === 'line') {
        await interaction.update({ content: 'Checking the current quote and completed games…', components: [] });
        await deliverPropFlowResult(interaction, state, Number(selected));
        return;
      }
      await interaction.update({ content: 'Loading the next step…', components: [] });
      if (action === 'league') {
        if (!sportsControl.isEnabled(selected?.toLowerCase(),
          await sportsControl.read(reviewQueueRoot), await sportsKeyOptions()))
          throw new Error('This sport’s data access ended. Run /prop again.');
        state.league = selected;
        await propFlow.loadTeams(state, { oddsKey: process.env.ODDS_API_KEY,
          bdlKey: process.env.BDL_NBA_API_KEY });
        state.stage = 'team';
      } else if (action === 'team') {
        state.team = state.teams.find(row => row.value === selected);
        if (!state.team) throw new Error('Selected team is no longer available.');
        await propFlow.loadPlayers(state, { bdlKey: process.env.BDL_NBA_API_KEY });
        state.stage = 'player';
      } else if (action === 'player') {
        state.player = state.players.find(row => row.value === selected);
        if (!state.player) throw new Error('Selected player is no longer active.');
        state.stage = 'stat';
      } else if (action === 'stat') {
        if (!propFlow.STATS[state.league]?.some(([value]) => value === selected))
          throw new Error('This stat is unavailable for that league.');
        state.stat = selected;
        await propFlow.loadLines(state, { root: reviewQueueRoot, oddsKey: process.env.ODDS_API_KEY });
        state.stage = 'line';
      }
      state.page = 0;
      await interaction.editReply({ ...propFlow.render(state), allowedMentions: { parse: [] } });
    } catch (error) {
      console.warn('Private prop flow held:', error.message);
      await interaction.editReply({ content: `Search unavailable: ${error.message}`, components: [] });
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('propflow:')) {
    if (!trendsGuild()) { await interaction.reply({ flags: 64, content: 'Use Trends-tool in the KBH server.' }); return; }
    const [, id, action] = interaction.customId.split(':');
    let state;
    try { state = propFlow.get(id, interaction.user.id); }
    catch (error) { await interaction.reply({ flags: 64, content: error.message }); return; }
    if (state.league && !sportsControl.isEnabled(state.league.toLowerCase(),
      await sportsControl.read(reviewQueueRoot), { env: process.env })) {
      await interaction.reply({ flags: 64, content: 'This sport was turned off.' }); return;
    }
    await interaction.deferReply({ flags: 64 });
    try {
      const value = interaction.fields.getTextInputValue('value').trim();
      if (action === 'find-modal' && state.stage === 'player') {
        const matches = state.players.filter(row => row.label.toLowerCase().includes(value.toLowerCase()));
        if (!matches.length) throw new Error('No active roster player matches that name.');
        state.players = matches; state.page = 0;
        await interaction.editReply({ ...propFlow.render(state), allowedMentions: { parse: [] } });
      } else if (action === 'custom' && state.stage === 'line') {
        await deliverPropFlowResult(interaction, state, Number(value));
      } else throw new Error('This search step expired. Run /prop again.');
    } catch (error) {
      await interaction.editReply({ content: `Search unavailable: ${error.message}`, components: [] });
    }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('trends-ui:')) {
    if (['trends-ui:search', 'trends-ui:search-other'].includes(interaction.customId)) {
      if (!trendsGuild()) {
        await interaction.reply({ flags: 64, content: 'Use Trends-tool in the KBH server.' });
        return;
      }
      await startPrivatePropFlow(interaction);
      return;
    }
    if (!trendsMember()) {
      await interaction.reply({ ephemeral: true, content: 'Open Trends-tool in the VIP prop search channel.' });
      return;
    }
    if (interaction.customId === 'trends-ui:board') {
      const field = (id, label, hint, required = true) => new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(hint)
          .setStyle(TextInputStyle.Short).setRequired(required));
      const modal = new ModalBuilder().setCustomId('trends-ui-board').setTitle('Browse NBA matchup board')
        .addComponents(field('team', 'Team in upcoming game', 'Pacers'),
          field('stat', 'Stat (optional)', 'all, points, rebounds, or assists', false),
          field('minimum', 'Minimum hit rate % (optional)', '80, 85, 90, or 95', false));
      await interaction.showModal(modal);
      return;
    }
    if (['NFL', 'NHL', 'MLB'].some(sport => interaction.customId === `trends-ui:board-${sport}`)) {
      const sport = interaction.customId.slice('trends-ui:board-'.length);
      await interaction.showModal(new ModalBuilder().setCustomId(`trends-ui-board-other:${sport}`)
        .setTitle(`Browse ${sport} current prop board`).addComponents(
          new ActionRowBuilder().addComponents(new TextInputBuilder()
            .setCustomId('team').setLabel('Team in upcoming game')
            .setPlaceholder('Enter a team name').setStyle(TextInputStyle.Short).setRequired(true)),
          new ActionRowBuilder().addComponents(new TextInputBuilder()
            .setCustomId('minimum').setLabel('Minimum season hit rate %')
            .setPlaceholder('80, 85, 90, or 95').setStyle(TextInputStyle.Short).setRequired(false))));
      return;
    }
    if (interaction.customId === 'trends-ui:builder-add') {
      const field = (id, label, hint) => new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(hint)
          .setStyle(TextInputStyle.Short).setRequired(true));
      await interaction.showModal(new ModalBuilder().setCustomId('trends-ui-builder-add')
        .setTitle('Add a verified NBA prop').addComponents(
          field('team', 'Team in upcoming game', 'Pacers'),
          field('player', 'Full player name', 'Pascal Siakam'),
          field('stat', 'Statistic', 'points, rebounds, or assists'),
          field('line', 'Exact currently quoted line', 'e.g. 18.5')));
      return;
    }
    if (interaction.customId === 'trends-ui:builder-remove') {
      await interaction.showModal(new ModalBuilder().setCustomId('trends-ui-builder-remove')
        .setTitle('Remove NBA builder leg').addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('number').setLabel('Leg number (1–4)')
            .setPlaceholder('1').setStyle(TextInputStyle.Short).setRequired(true))));
      return;
    }
    if (interaction.customId.startsWith('trends-ui:builder-')) {
      await interaction.deferReply({ ephemeral: true });
      try {
        const args = { root: reviewQueueRoot, userId: interaction.user.id };
        let content;
        if (interaction.customId === 'trends-ui:builder-review') {
          const result = await reviewNbaBuilder({ ...args, oddsKey: process.env.ODDS_API_KEY,
            bdlKey: process.env.BDL_NBA_API_KEY });
          content = formatNbaCombo(result);
        } else {
          const result = interaction.customId === 'trends-ui:builder-clear' ?
            await clearNbaBuilder(args) : await getNbaBuilder(args);
          content = formatNbaBuilder(result);
        }
        if (content.length > 1900) throw new Error('Research view exceeds Discord message limit');
        if (interaction.customId === 'trends-ui:builder-review') await sendTrendDm(interaction, content);
        else await interaction.editReply({ content, components: builderControls(), allowedMentions: { parse: [] } });
      } catch (error) {
        console.warn('NBA Trends-tool builder action held:', error.message);
        await interaction.editReply(`NBA builder could not complete: ${error.message}. No bet was placed.`);
      }
      return;
    }
    if (interaction.customId === 'trends-ui:recent') {
      await interaction.deferReply({ ephemeral: true });
      try {
        const channel = await client.channels.fetch(process.env.TRENDS_NBA_CHANNEL_ID || '1571285528882450623');
        if (channel?.parentId !== (process.env.TRENDS_NBA_CATEGORY_ID || '1562152752044580894'))
          throw new Error('Private NBA channel could not be verified');
        const messages = await channel.messages.fetch({ limit: 50 });
        const rows = [...messages.values()].filter(message => message.author?.id === client.user.id &&
          message.content?.startsWith('**Trends-tool · NBA')).slice(0, 5);
        await interaction.editReply({ content: rows.length ?
          `**Recent NBA research posts** (open each for its quote and check time)\n` +
          rows.map(message => `• ${message.createdAt.toISOString().slice(0, 16)} UTC · ` +
            `https://discord.com/channels/${interaction.guildId}/${channel.id}/${message.id}`).join('\n') +
          '\nHistorical posts may contain expired lines. Recheck the current market before acting.' :
          'No NBA trend posts are available yet. The bot only publishes when the current evidence passes its checks.' });
      } catch (error) {
        console.warn('Trends-tool recent browser unavailable:', error.message);
        await interaction.editReply('Recent NBA posts are unavailable right now. Try again shortly.');
      }
      return;
    }
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('trends-ui-builder-')) {
    if (!trendsMember()) {
      await interaction.reply({ ephemeral: true, content: 'Open Trends-tool in the VIP prop search channel.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const args = { root: reviewQueueRoot, userId: interaction.user.id };
      const result = interaction.customId === 'trends-ui-builder-remove' ?
        await removeNbaBuilderLeg({ ...args,
          number: Number(interaction.fields.getTextInputValue('number').trim()) }) :
        await addNbaBuilderLeg({ ...args, oddsKey: process.env.ODDS_API_KEY,
          bdlKey: process.env.BDL_NBA_API_KEY,
          query: { team: interaction.fields.getTextInputValue('team').trim(),
            player: interaction.fields.getTextInputValue('player').trim(),
            stat: interaction.fields.getTextInputValue('stat').trim().toLowerCase(),
            side: 'over', line: Number(interaction.fields.getTextInputValue('line').trim()) } });
      const content = formatNbaBuilder(result);
      if (content.length > 1900) throw new Error('Research view exceeds Discord message limit');
      await interaction.editReply({ content, components: builderControls(), allowedMentions: { parse: [] } });
    } catch (error) {
      console.warn('NBA Trends-tool builder entry held:', error.message);
      await interaction.editReply(`NBA builder could not complete: ${error.message}. No bet was placed.`);
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId === 'trends-ui-board') {
    if (!trendsMember()) {
      await interaction.reply({ ephemeral: true, content: 'Open Trends-tool in the VIP prop search channel.' });
      return;
    }
    const stat = interaction.fields.getTextInputValue('stat').trim().toLowerCase() || 'all';
    const rawMinimum = interaction.fields.getTextInputValue('minimum').trim() || '80';
    if (!['all', 'points', 'rebounds', 'assists'].includes(stat) ||
        !['80', '85', '90', '95'].includes(rawMinimum)) {
      await interaction.reply({ ephemeral: true,
        content: 'Use all, points, rebounds, or assists and a minimum of 80, 85, 90, or 95 percent.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const board = await researchNbaBoard({ root: reviewQueueRoot,
        oddsKey: process.env.ODDS_API_KEY, bdlKey: process.env.BDL_NBA_API_KEY,
        team: interaction.fields.getTextInputValue('team').trim(), stat,
        minHitRate: Number(rawMinimum) / 100 });
      await sendTrendDm(interaction, boardBlocks(board, 'NBA'));
    } catch (error) {
      console.warn('NBA Trends-tool board held:', error.message);
      await interaction.editReply(`NBA board could not complete: ${error.message}. No pick was posted.`);
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId === 'trends-ui-search-other') {
    if (!trendsMember()) {
      await interaction.reply({ ephemeral: true, content: 'Open Trends-tool in the VIP prop search channel.' });
      return;
    }
    const sport = interaction.fields.getTextInputValue('sport').trim().toUpperCase();
    const team = interaction.fields.getTextInputValue('team').trim();
    const player = interaction.fields.getTextInputValue('player').trim();
    const stat = interaction.fields.getTextInputValue('stat').trim().toLowerCase().replaceAll(' ', '_');
    const rawLine = interaction.fields.getTextInputValue('line').trim();
    const line = rawLine ? Number(rawLine) : null;
    const allowed = { NFL: ['receptions', 'receiving_yards', 'rushing_yards'],
      NHL: ['shots_on_goal', 'points'], MLB: ['hits'] };
    if (!allowed[sport]?.includes(stat) || team.length < 3 || team.length > 80 ||
        player.length < 3 || player.length > 100 ||
        (rawLine && (!Number.isFinite(line) || line < 0 || line > 1000))) {
      await interaction.reply({ ephemeral: true,
        content: 'Enter NFL (receptions, receiving_yards, rushing_yards), NHL (shots_on_goal, points), or MLB (hits), plus a team and full player name. Optional line: 0–1000.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    await replyToLiveTrendSearch(interaction, { root: reviewQueueRoot,
      apiKey: process.env.ODDS_API_KEY, sport, team, player, stat, side: 'over', line });
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('trends-ui-board-other:')) {
    if (!trendsMember()) {
      await interaction.reply({ ephemeral: true, content: 'Open Trends-tool in the VIP prop search channel.' });
      return;
    }
    const sport = interaction.customId.split(':')[1];
    const rawMinimum = interaction.fields.getTextInputValue('minimum').trim() || '80';
    if (!['NFL', 'NHL', 'MLB'].includes(sport) || !['80', '85', '90', '95'].includes(rawMinimum)) {
      await interaction.reply({ ephemeral: true, content: 'Choose a minimum of 80, 85, 90, or 95 percent.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const board = await researchMultiSportBoard({ root: reviewQueueRoot,
        oddsKey: process.env.ODDS_API_KEY, sport,
        team: interaction.fields.getTextInputValue('team').trim(),
        minHitRate: Number(rawMinimum) / 100 });
      await sendTrendDm(interaction, boardBlocks(board, sport));
    } catch (error) {
      console.warn('Multi-sport Trends-tool modal board held:', error.message);
      await interaction.editReply(`Current matchup board could not complete: ${error.message}. No pick was posted.`);
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId === 'trends-ui-search') {
    if (!trendsMember()) {
      await interaction.reply({ ephemeral: true, content: 'Open Trends-tool in the VIP prop search channel.' });
      return;
    }
    const stat = interaction.fields.getTextInputValue('stat').trim().toLowerCase();
    const rawLine = interaction.fields.getTextInputValue('line').trim();
    const line = rawLine ? Number(rawLine) : null;
    if (!['points', 'rebounds', 'assists'].includes(stat) ||
        (rawLine && (!Number.isFinite(line) || line < 0 || line > 1000))) {
      await interaction.reply({ ephemeral: true,
        content: 'Use points, rebounds, or assists. The optional line must be a number from 0 to 1000.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const result = await researchNba({ root: reviewQueueRoot,
        oddsKey: process.env.ODDS_API_KEY, bdlKey: process.env.BDL_NBA_API_KEY,
        team: interaction.fields.getTextInputValue('team').trim(),
        player: interaction.fields.getTextInputValue('player').trim(),
        stat, side: 'over', line });
      const content = nbaResult(result);
      if (content.length > 1900) throw new Error('The research card is too long; choose an exact line');
      await sendTrendDm(interaction, content);
      try { await recordTrendSearch({ root: reviewQueueRoot, userId: interaction.user.id,
        query: { sport: 'NBA', player: result.player, stat, side: 'over', line: result.line } }); }
      catch (error) { console.warn('NBA Trends-tool search ledger unavailable:', error.message); }
    } catch (error) {
      console.warn('NBA Trends-tool modal search held:', error.message);
      await interaction.editReply(`NBA search could not complete: ${error.message}. No pick was posted.`);
    }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('calendar-editorial:')) {
    let lockedMessageId;
    try {
      await interaction.deferReply({ ephemeral: true });
      const action = parseEditorialButton(interaction.customId);
      if (!action || interaction.guildId !== process.env.DISCORD_GUILD_ID
        || interaction.channelId !== socialPostApprovalChannelId || !calendarApproverIds.has(interaction.user.id)
        || interaction.message.author?.id !== client.user.id)
        throw new Error('Only Kobe or the KBH owner can decide an authentic private editorial draft.');
      if (calendarEditorialDecisionsInFlight.has(interaction.message.id)) throw new Error('This draft decision is already in progress.');
      calendarEditorialDecisionsInFlight.add(interaction.message.id);
      lockedMessageId = interaction.message.id;
      const current = await interaction.channel.messages.fetch(interaction.message.id);
      const active = current.components.flatMap(row => row.toJSON().components)
        .some(button => button.custom_id === interaction.customId && button.disabled !== true);
      if (!active) throw new Error('This draft was already decided. No new post was queued.');
      const draft = (await editorialDrafts()).find(item => item.slot.id === action.id);
      if (!draft || draft.digest !== action.digest || current.embeds?.[0]?.footer?.text !== draft.marker)
        throw new Error('This draft changed or its slot closed. No post was scheduled.');
      if (action.action === 'reject') {
        await current.edit({ components: editorialReviewPayload(draft, true).components });
        await interaction.editReply('Draft rejected. No X post or Instagram Story was queued.');
        return;
      }
      const result = await submitApprovedCalendar({ slot: draft.slot, xText: draft.draft.xText,
        bytes: draft.bytes, approvedBy: interaction.user.id,
        evidence: `${draft.draft.evidence}; Kobe calendar email 2026-11-09; exact private card ${interaction.message.id}`,
        triggerType: 'approved_editorial_calendar_card' });
      await current.edit({ components: editorialReviewPayload(draft, true).components });
      await interaction.editReply(result.status === 409
        ? `${draft.slot.id} was already queued. No duplicate was created; check /calendar-status.`
        : `${draft.slot.id} approved for ${draft.slot.scheduledAt}. X and Instagram Story are queued separately; check /calendar-status for receipts.`);
    } catch (error) {
      console.error('Editorial calendar decision needs attention:', error.message);
      await respondToInteractionFailure(interaction, `${error.message || 'Calendar draft needs attention.'} Check /calendar-status before retrying an uncertain queue.`, 'Editorial calendar interaction');
    } finally { if (lockedMessageId) calendarEditorialDecisionsInFlight.delete(lockedMessageId); }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('calendar-education:')) {
    let lockedMessageId;
    try {
      await interaction.deferReply({ ephemeral: true });
      const action = parseEducationButton(interaction.customId);
      if (!action || interaction.guildId !== process.env.DISCORD_GUILD_ID
        || interaction.channelId !== socialPostApprovalChannelId || !calendarApproverIds.has(interaction.user.id)
        || interaction.message.author?.id !== client.user.id)
        throw new Error('Only Kobe or the KBH owner can decide an authentic private education draft.');
      if (calendarEducationDecisionsInFlight.has(interaction.message.id)) throw new Error('This draft decision is already in progress.');
      calendarEducationDecisionsInFlight.add(interaction.message.id);
      lockedMessageId = interaction.message.id;
      const current = await interaction.channel.messages.fetch(interaction.message.id);
      const active = current.components.flatMap(row => row.toJSON().components)
        .some(button => button.custom_id === interaction.customId && button.disabled !== true);
      if (!active) throw new Error('This draft was already decided. No new post was queued.');
      const draft = (await educationDrafts()).find(item => item.slot.id === action.id);
      if (!draft || draft.digest !== action.digest || current.embeds?.[0]?.footer?.text !== draft.marker)
        throw new Error('This draft changed or its slot closed. No post was scheduled.');
      if (action.action === 'reject') {
        await current.edit({ components: educationReviewPayload(draft, true).components });
        await interaction.editReply('Draft rejected. No X post or Instagram Story was queued.');
        return;
      }
      const result = await submitApprovedCalendar({ slot: draft.slot, xText: draft.topic.xText,
        bytes: draft.bytes, approvedBy: interaction.user.id,
        evidence: `Kobe education email 2026-11-09; KBH original ${draft.topic.id}; exact private card ${interaction.message.id}`,
        triggerType: 'approved_education_calendar_card' });
      await current.edit({ components: educationReviewPayload(draft, true).components });
      await interaction.editReply(result.status === 409
        ? `${draft.slot.id} was already queued. No duplicate was created; check /calendar-status.`
        : `${draft.slot.id} approved for ${draft.slot.scheduledAt}. X and Instagram Story are queued separately; check /calendar-status for receipts.`);
    } catch (error) {
      console.error('Education calendar decision needs attention:', error.message);
      await respondToInteractionFailure(interaction, `${error.message || 'Calendar draft needs attention.'} Check /calendar-status before retrying an uncertain queue.`, 'Education calendar interaction');
    } finally { if (lockedMessageId) calendarEducationDecisionsInFlight.delete(lockedMessageId); }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('free-result:')) {
    try {
      if (!freePickResultApprovals) throw new Error('Free Pick result approvals are not configured.');
      const context = { customId: interaction.customId, userId: interaction.user.id,
        requestGuildId: interaction.guildId, channelId: interaction.channelId, messageId: interaction.message.id };
      if (interaction.customId.startsWith('free-result:edit:')) {
        const draft = await freePickResultApprovals.beginEdit(context);
        const modal = new ModalBuilder()
          .setCustomId(`free-result-edit:${draft.key}:${draft.digest}:${draft.messageId}`)
          .setTitle('Customize Free Pick result');
        modal.addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('opener').setLabel('Optional opener; wager and final stay locked')
            .setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(80).setValue(draft.opener || '')));
        await interaction.showModal(modal);
      } else {
        await interaction.deferReply({ ephemeral: true });
        const result = await freePickResultApprovals.decide(context);
        await interaction.editReply(result.status === 'REJECTED'
          ? 'Result rejected. No X reply or Instagram result was posted.'
          : result.receipt?.status === 'awaiting_original_post'
            ? 'Result approved. The X reply is waiting for the original X post receipt; check the Instagram Story queue separately.'
            : result.receipt?.status === 'needs_attention'
              ? 'Result approved, but X delivery needs attention. Do not retry without checking the queue; check the Instagram Story receipt separately.'
              : 'Result approved and the X reply requested. Check its delivery receipt and the Instagram Story receipt separately.');
      }
    } catch (error) { await respondToInteractionFailure(interaction, error.message || 'Result approval needs attention.', 'Free Pick result approval'); }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('free-result-edit:')) {
    try {
      await interaction.deferReply({ ephemeral: true });
      if (!freePickResultApprovals) throw new Error('Free Pick result approvals are not configured.');
      const match = interaction.customId.match(/^free-result-edit:([a-f0-9]{20}):([a-f0-9]{20}):(\d+)$/);
      if (!match) throw new Error('Invalid Free Pick result edit form.');
      await freePickResultApprovals.edit({ key: match[1], digest: match[2], messageId: match[3],
        opener: interaction.fields.getTextInputValue('opener'), userId: interaction.user.id,
        requestGuildId: interaction.guildId, channelId: interaction.channelId });
      await interaction.editReply('The result opener was updated on the private card. Review it, then approve or reject.');
    } catch (error) { await respondToInteractionFailure(interaction, error.message || 'Result edit needs attention.', 'Free Pick result edit'); }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('arbitrage-review:')) {
    try {
      await interaction.deferReply({ ephemeral: true });
      if (!arbitragePaperMonitor) throw new Error('The arbitrage paper test is not running.');
      const result = await arbitragePaperMonitor.decide({
        customId: interaction.customId, userId: interaction.user.id,
        guildId: interaction.guildId, channelId: interaction.channelId, message: interaction.message
      });
      await interaction.editReply(result.status === 'PUBLISHED' ? 'Rechecked and posted to the VIP arbitrage channel.'
        : result.status === 'DRY_RUN_APPROVED' ? 'Recheck passed. Dry-run approval recorded; member posting is still safely disabled.'
        : result.status === 'EXPIRED_AT_APPROVAL' ? 'The prices changed or the edge disappeared. Nothing was posted.'
        : result.status === 'REJECTED' ? 'Rejected. Nothing was posted.'
        : 'This card was already decided; no duplicate action was taken.');
    } catch (error) {
      await respondToInteractionFailure(interaction, error.message || 'Arbitrage review needs attention. Nothing was posted.', 'Arbitrage review interaction');
    }
    return;
  }
  if ((interaction.isButton() || interaction.isStringSelectMenu()) && interaction.customId.startsWith('expert-pulse:')) {
    try {
      if (interaction.isButton() && /^expert-pulse:approve-all:[a-f0-9]{20}:\d+$/.test(interaction.customId)) {
        const [, , digest, page] = interaction.customId.split(':');
        const modal = new ModalBuilder()
          .setCustomId(`expert-pulse-approve-all:${digest}:${page}:${interaction.message.id}`)
          .setTitle('Approve all pending experts');
        const confirmation = new TextInputBuilder().setCustomId('confirmation')
          .setLabel('Type APPROVE ALL to post pending experts')
          .setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(20);
        modal.addComponents(new ActionRowBuilder().addComponents(confirmation));
        await interaction.showModal(modal);
        return;
      }
      if (interaction.isButton() && /^expert-pulse:submit:[a-f0-9]{20}:\d+$/.test(interaction.customId)) {
        const digest = interaction.customId.split(':')[2];
        const modal = new ModalBuilder().setCustomId(`expert-pulse-submit:${digest}`).setTitle('Submit a capper for review');
        const name = new TextInputBuilder().setCustomId('name').setLabel('Capper name')
          .setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(80);
        const message = new TextInputBuilder().setCustomId('message').setLabel('Message or notes (optional)')
          .setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1500);
        modal.addComponents(new ActionRowBuilder().addComponents(name), new ActionRowBuilder().addComponents(message));
        await interaction.showModal(modal);
        return;
      }
      if (interaction.isButton() && /^expert-pulse:edit:[a-f0-9]{20}:\d+$/.test(interaction.customId)) {
        const digest = interaction.customId.split(':')[2];
        const modal = new ModalBuilder().setCustomId(`expert-pulse-edit:${digest}`).setTitle('Edit Kobe’s cheat-sheet note');
        const note = new TextInputBuilder().setCustomId('note').setLabel('Note shown on review and VIP message')
          .setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(500);
        modal.addComponents(new ActionRowBuilder().addComponents(note));
        await interaction.showModal(modal);
        return;
      }
      await interaction.deferReply({ ephemeral: true });
      if (!expertPulse) throw new Error('Expert pulse review and VIP channels are not configured.');
      const result = await expertPulse.decide({ customId: interaction.customId,
        values: interaction.isStringSelectMenu() ? interaction.values : [],
        userId: interaction.user.id, ownerId: interaction.guild?.ownerId,
        guildId: interaction.guildId, channelId: interaction.channelId, messageId: interaction.message.id });
      await interaction.editReply(result.status === 'PUBLISHED' ? `${result.expert} approved and posted to the private VIP channel.`
        : result.status === 'REJECTED' ? `${result.expert} rejected; this expert was not posted to VIP.`
        : result.status === 'PAGE_CHANGED' ? `Showing expert page ${result.page} of ${result.pages}.`
          : 'Combined expert trends refreshed. Each expert still requires a separate decision.');
    } catch (error) {
      await respondToInteractionFailure(interaction, error.message || 'Expert pulse review needs attention.', 'Expert pulse interaction');
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('expert-pulse-approve-all:')) {
    try {
      await interaction.deferReply({ ephemeral: true });
      if (!expertPulse) throw new Error('Expert cheat sheet is not configured.');
      const match = interaction.customId.match(/^expert-pulse-approve-all:([a-f0-9]{20}):(\d+):(\d+)$/);
      if (!match) throw new Error('This full-sheet approval form is invalid.');
      const result = await expertPulse.approveAll({ digest: match[1], page: Number(match[2]), messageId: match[3],
        confirmation: interaction.fields.getTextInputValue('confirmation'),
        userId: interaction.user.id, ownerId: interaction.guild?.ownerId,
        guildId: interaction.guildId, channelId: interaction.channelId });
      await interaction.editReply(`Approved ${result.count} pending experts and posted the approved sheet in the private VIP channel.`);
    } catch (error) {
      await respondToInteractionFailure(interaction, error.message || 'Could not approve the full sheet.', 'Full expert sheet approval');
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('expert-pulse-submit:')) {
    try {
      await interaction.deferReply({ ephemeral: true });
      if (!expertPulse) throw new Error('Expert cheat sheet is not configured.');
      const digest = interaction.customId.match(/^expert-pulse-submit:([a-f0-9]{20})$/)?.[1];
      if (!digest) throw new Error('This capper form is invalid.');
      const result = await expertPulse.submitManual({ digest,
        name: interaction.fields.getTextInputValue('name'),
        message: interaction.fields.getField('message', false)?.value || '',
        userId: interaction.user.id, ownerId: interaction.guild?.ownerId,
        guildId: interaction.guildId, channelId: interaction.channelId });
      await interaction.editReply(result.status === 'DUPLICATE'
        ? `${result.name} already has a pending or approved card in this channel.`
        : `${result.name} is formatted in the private review channel. Approve or reject the card there.`);
    } catch (error) {
      await respondToInteractionFailure(interaction, error.message || 'Could not format this capper.', 'Manual expert submission');
    }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('expert-manual:')) {
    try {
      if (!expertPulse) throw new Error('Expert cheat sheet is not configured.');
      if (interaction.customId.startsWith('expert-manual:edit:')) {
        const draft = await expertPulse.beginManualEdit({ customId: interaction.customId,
          userId: interaction.user.id, ownerId: interaction.guild?.ownerId,
          guildId: interaction.guildId, channelId: interaction.channelId, messageId: interaction.message.id });
        const modal = new ModalBuilder().setCustomId(`expert-manual-edit:${draft.id}:${interaction.message.id}`)
          .setTitle('Edit manual expert message');
        modal.addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder().setCustomId('message').setLabel('Exact note to show in VIP')
            .setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(1500).setValue(draft.message)));
        await interaction.showModal(modal);
        return;
      }
      await interaction.deferReply({ ephemeral: true });
      const result = await expertPulse.decideManual({ customId: interaction.customId,
        userId: interaction.user.id, ownerId: interaction.guild?.ownerId,
        guildId: interaction.guildId, channelId: interaction.channelId, messageId: interaction.message.id });
      await interaction.editReply(result.status === 'APPROVED'
        ? `${result.name} is approved and posted to the private VIP channel as a manual submission.`
        : `${result.name} was rejected; nothing was posted to VIP.`);
    } catch (error) {
      await respondToInteractionFailure(interaction, error.message || 'Could not decide this capper.', 'Manual expert decision');
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('expert-manual-edit:')) {
    try {
      await interaction.deferReply({ ephemeral: true });
      if (!expertPulse) throw new Error('Expert cheat sheet is not configured.');
      const match = interaction.customId.match(/^expert-manual-edit:([a-f0-9]{16}):(\d+)$/);
      if (!match) throw new Error('Invalid manual expert edit form.');
      await expertPulse.editManual({ id: match[1], messageId: match[2], message: interaction.fields.getTextInputValue('message'),
        userId: interaction.user.id, ownerId: interaction.guild?.ownerId,
        guildId: interaction.guildId, channelId: interaction.channelId });
      await interaction.editReply('Manual expert message updated. Review the card before approval.');
    } catch (error) {
      await respondToInteractionFailure(interaction, error.message || 'Could not edit this expert message.', 'Manual expert edit');
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('expert-pulse-edit:')) {
    try {
      await interaction.deferReply({ ephemeral: true });
      if (!expertPulse) throw new Error('Expert cheat sheet is not configured.');
      const digest = interaction.customId.match(/^expert-pulse-edit:([a-f0-9]{20})$/)?.[1];
      if (!digest) throw new Error('This cheat-sheet edit is invalid.');
      await expertPulse.editNote({ digest, note: interaction.fields.getTextInputValue('note'),
        userId: interaction.user.id, ownerId: interaction.guild?.ownerId,
        guildId: interaction.guildId, channelId: interaction.channelId });
      await interaction.editReply('Kobe’s note updated on the review and approved VIP cheat sheet. Verified records stay locked.');
    } catch (error) {
      await respondToInteractionFailure(interaction, error.message || 'Could not update the cheat-sheet note.', 'Expert cheat-sheet edit');
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('source-edit:')) {
    try { await handleSourceEditSubmit(interaction); }
    catch (error) { await respondToInteractionFailure(interaction, error.message || 'Could not edit this pick.', 'Pick edit interaction'); }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('writeup-edit:')) {
    try { await handlePublishedWriteupEditSubmit(interaction); }
    catch (error) { await respondToInteractionFailure(interaction, error.message || 'Could not edit this writeup.', 'Published writeup edit'); }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('recap-edit:')) {
    try {
      await interaction.deferReply({ ephemeral: true });
      const match = interaction.customId.match(/^recap-edit:([a-z0-9_-]+):([a-f0-9]{20}):([a-f0-9]{20})$/);
      const workflow = recapApprovalWorkflows.find((entry) => entry.config.workflow_id === match?.[1]);
      if (!workflow) throw new Error('Unknown recap edit workflow.');
      await workflow.engine.editNote({ key: match[2], digest: match[3], note: interaction.fields.getTextInputValue('note'),
        userId: interaction.user.id, guildId: interaction.guildId, channelId: interaction.channelId });
      await interaction.editReply('Recap note updated. All original wagers and verified results remain locked; review the revised card before posting.');
    } catch (error) { await respondToInteractionFailure(interaction, error.message || 'Could not edit this recap.', 'Recap edit interaction'); }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('recap-review:')) {
    try {
      if (/^recap-review:[a-z0-9_-]+:edit:/.test(interaction.customId)) {
        const workflowId = interaction.customId.split(':')[1];
        const workflow = recapApprovalWorkflows.find((entry) => entry.config.workflow_id === workflowId);
        if (!workflow) throw new Error('This recap workflow is not configured.');
        const draft = await workflow.engine.beginEdit({ customId: interaction.customId, userId: interaction.user.id,
          guildId: interaction.guildId, channelId: interaction.channelId, messageId: interaction.message.id });
        await interaction.showModal({ custom_id: `recap-edit:${workflowId}:${draft.key}:${draft.digest}`, title: 'Edit recap commentary',
          components: [{ type: 1, components: [{ type: 4, custom_id: 'note', label: 'Recap commentary; results stay locked',
            style: 2, max_length: 2000, required: false, value: draft.note }] }] });
        return;
      }
      await interaction.deferReply({ ephemeral: true });
      const workflowId = interaction.customId.match(/^recap-review:([a-z0-9_-]+):(?:approve|reject):/)?.[1] || 'exclusive';
      const workflow = recapApprovalWorkflows.find((entry) => entry.config.workflow_id === workflowId);
      if (!workflow) throw new Error('This recap approval workflow is not configured.');
      const result = await workflow.engine.decide({ customId: interaction.customId, userId: interaction.user.id,
        guildId: interaction.guildId, channelId: interaction.channelId, messageId: interaction.message.id });
      await interaction.editReply(result.status === 'REJECTED' ? 'Recap rejected. Nothing was sent to members.'
        : result.status === 'ALREADY_PUBLISHED' ? 'This recap was already posted. No duplicate was sent.'
        : `Approved recap sent to <#${workflow.config.destination_channel_id}>.`);
    } catch (error) {
      console.error('Recap approval action needs attention:', error.message);
      await respondToInteractionFailure(interaction, error.message || 'Recap action needs attention. Check the card receipts before retrying.', 'Recap review interaction');
    }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('trend-review:')) {
    try {
      await handleTrendReviewButton(interaction);
    } catch (error) {
      console.error(error);
      await respondToInteractionFailure(interaction, 'Unable to complete this Trends action. No public post was made.', 'Trends interaction');
    }
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith('trend-edit:')) {
    try { await handleTrendEditSubmit(interaction); }
    catch (error) { await respondToInteractionFailure(interaction, error.message || 'Could not edit this Trends sheet.', 'Trends edit interaction'); }
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith('source-review:')) {
    try {
      if (interaction.customId.endsWith(':edit')) await handleSourceEditButton(interaction);
      else await handleSourceReviewButton(interaction);
    } catch (error) {
      console.error(error);
      await respondToInteractionFailure(interaction, 'Unable to complete this review action. No member-facing post was made.', 'Pick review interaction');
    }
    return;
  }

  if (interaction.isButton() && interaction.customId === WELCOME_BUTTON_ID) {
    try {
      await interaction.deferReply({ ephemeral: true });
      if (welcomedMemberIds.has(interaction.user.id)) {
        await interaction.editReply('Your welcome was already sent. Check your DMs, including any message requests.');
        return;
      }
      try {
        const guild = await client.guilds.fetch(process.env.DISCORD_GUILD_ID);
        const member = await guild.members.fetch(interaction.user.id);
        const paid = [...vipRoleIds()].some(id => member.roles.cache.has(id));
        await interaction.user.send(paid ? buildVipWelcome() : { embeds: [buildWelcomeDm()] });
        welcomedMemberIds.add(interaction.user.id);
        await interaction.editReply('Welcome sent—check your DMs.');
      } catch (dmError) {
        console.warn(`Welcome DM blocked for ${interaction.user.id}:`, dmError);
        await interaction.editReply({
          content: 'Your DMs are blocked, so here is the same welcome privately in Discord:',
          embeds: [buildWelcomeDm()]
        });
      }
    } catch (error) {
      console.error(error);
      await respondToInteractionFailure(interaction, 'I could not send the welcome right now. Please try the button again in a moment.', 'Welcome interaction');
    }
    return;
  }

  if (interaction.isMessageContextMenuCommand() && interaction.commandName === 'Edit writeup') {
    try { await handlePublishedWriteupEditButton(interaction); }
    catch (error) { await respondToInteractionFailure(interaction, error.message || 'Could not open this writeup for editing.', 'Published writeup edit'); }
    return;
  }
  if (interaction.isMessageContextMenuCommand() && interaction.commandName === 'Share to free plays') {
    try { await handleShareWriteupToFree(interaction); }
    catch (error) { await respondToInteractionFailure(interaction, error.message || 'Could not share this writeup.', 'Free writeup share'); }
    return;
  }

  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === 'trends-test-nfl') {
    const testChannelId = '1571966609881309375';
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID ||
        interaction.channelId !== testChannelId ||
        !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
      await interaction.reply({ ephemeral: true, content: 'Run this only as a channel manager in the private Trends test channel.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const categoryId = process.env.TRENDS_PRIVATE_CATEGORY_ID || '1571283598571475036';
      const channelFor = async id => {
        const channel = await client.channels.fetch(id);
        if (channel?.id !== testChannelId || channel.parentId !== categoryId ||
            channel.name !== '🧪・trends-test' || !channel.isTextBased() ||
            channel.permissionsFor(channel.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) !== false ||
            channel.permissionsFor(client.user)?.has(PermissionFlagsBits.SendMessages) !== true)
          throw new Error('Private Trends test channel is not verified writable');
        return channel;
      };
      const receipt = await runNflTestProof({ root: reviewQueueRoot,
        apiKey: process.env.ODDS_API_KEY, channelId: testChannelId, channelFor });
      await interaction.editReply(`NFL TEST: ${receipt.status}. ` +
        `${receipt.player || ''} ${receipt.messageId || ''} ${receipt.reason || ''}`.trim());
    } catch (error) {
      console.warn('NFL test proof held:', error.message);
      await interaction.editReply(`NFL TEST held: ${error.message}`);
    }
    return;
  }

  if (interaction.commandName === 'trends-test-feed') {
    const testChannelId = '1571966609881309375';
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID ||
        interaction.channelId !== testChannelId ||
        !interaction.memberPermissions?.has(PermissionFlagsBits.ManageChannels)) {
      await interaction.reply({ flags: 64,
        content: 'Run this only as a channel manager in the private Trends test channel.' });
      return;
    }
    await interaction.deferReply({ flags: 64 });
    try {
      const channel = await client.channels.fetch(testChannelId);
      const categoryId = process.env.TRENDS_PRIVATE_CATEGORY_ID || '1571283598571475036';
      if (channel?.parentId !== categoryId || channel.name !== '🧪・trends-test' ||
          channel.permissionsFor(channel.guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel) !== false)
        throw new Error('TEST channel is not verified private');
      const sport = interaction.options.getString('sport', true);
      const controls = await sportsControl.read(reviewQueueRoot);
      if (!sportsControl.isEnabled(sport.toLowerCase(), controls, await sportsKeyOptions()))
        throw new Error('This sport is off or its data provider is not ready');
      const report = await prepareDailyFeed({ sport, root: reviewQueueRoot,
        oddsKey: process.env.ODDS_API_KEY, bdlKey: process.env.BDL_NBA_API_KEY,
        collegeBaseUrl: process.env.FREE_PICK_SITE_PUBLISH_URL ||
          'https://bettinghub-publisher.kobedirwin.workers.dev',
        collegeSecret: process.env.FREE_PICK_SITE_PUBLISH_SECRET,
        threshold: controls.feedThreshold || 80 });
      const receipt = await publishDailyFeed({ root: reviewQueueRoot, report,
        channel, test: true });
      if (!receipt.messageIds?.length) throw new Error('No qualifying current prop for today’s private TEST');
      const observed = await channel.messages.fetch(receipt.messageIds[0]);
      if (!observed?.content?.startsWith('**TEST — NOT A PICK'))
        throw new Error('TEST post was not visible with the required label');
      await interaction.editReply(`Private TEST visible: https://discord.com/channels/${interaction.guildId}/${channel.id}/${observed.id}. Live feed remains off.`);
    } catch (error) {
      console.warn('Daily Trends TEST held:', error.message);
      await interaction.editReply(`Daily Trends TEST held: ${error.message}`);
    }
    return;
  }

  if (interaction.commandName === 'prop') {
    if (!trendsGuild()) {
      await interaction.reply({ flags: 64, content: 'Use Trends-tool in the KBH server.' });
      return;
    }
    await startPrivatePropFlow(interaction);
    return;
  }
  if (['player', 'matchup', 'ladder'].includes(interaction.commandName)) {
    if (!trendsMember()) {
      await interaction.reply({ ephemeral: true,
        content: 'Use this as a VIP member in the private Trends-tool search channel.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const options = { sport: interaction.options.getString('sport', true),
        player: interaction.options.getString('player'),
        stat: interaction.options.getString('stat'),
        team: interaction.options.getString('team'),
        opponent: interaction.options.getString('opponent'),
        line: interaction.options.getNumber('line'),
        lines: [interaction.options.getNumber('line_1'),
          interaction.options.getNumber('line_2'), interaction.options.getNumber('line_3')]
          .filter(value => value !== null) };
      const content = await runCollegeCommand(interaction.commandName, options, {
        baseUrl: process.env.FREE_PICK_SITE_PUBLISH_URL ||
          'https://bettinghub-publisher.kobedirwin.workers.dev',
        secret: process.env.FREE_PICK_SITE_PUBLISH_SECRET });
      if (content.length > 1900) throw new Error('College response exceeds Discord message limit');
      await sendTrendDm(interaction, content);
    } catch (error) {
      console.warn('College Trends request held:', error.message);
      await interaction.editReply('College data coming soon');
    }
    return;
  }

  if (interaction.commandName === 'trends-dashboard') {
    if (!trendsGuild()) {
      await interaction.reply({ ephemeral: true, content: 'Open Trends-tool in the KBH server.' });
      return;
    }
    await interaction.reply({ ephemeral: true, ...trendsDashboardPayload() });
    return;
  }

  if (interaction.commandName === 'trends-builder') {
    if (!trendsMember()) {
      await interaction.reply({ ephemeral: true, content: 'Use this command as a VIP member in the private Trends-tool search channel.' });
      return;
    }
    try {
      const result = await getNbaBuilder({ root: reviewQueueRoot, userId: interaction.user.id });
      await interaction.reply({ ephemeral: true, content: formatNbaBuilder(result),
        components: builderControls(), allowedMentions: { parse: [] } });
    } catch (error) {
      console.warn('NBA Trends-tool builder unavailable:', error.message);
      await interaction.reply({ ephemeral: true, content: 'The private NBA builder is unavailable right now.' });
    }
    return;
  }

  if (interaction.commandName === 'trends-player' || interaction.commandName === 'trends-team') {
    if (!trendsMember()) {
      await interaction.reply({ ephemeral: true, content: 'Use this command as a VIP member in the private Trends-tool search channel.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const team = interaction.options.getString('team', true);
      const player = interaction.commandName === 'trends-player' ?
        interaction.options.getString('player', true) : null;
      const result = player ? await playerProfile({ team, player,
        apiKey: process.env.BDL_NBA_API_KEY }) : await teamProfile({ team,
        apiKey: process.env.BDL_NBA_API_KEY });
      const content = player ? formatPlayerProfile(result) : formatTeamProfile(result);
      if (content.length > 1900) throw new Error('Profile exceeds Discord message limit');
      await sendTrendDm(interaction, content);
    } catch (error) {
      console.warn('NBA Trends-tool profile held:', error.message);
      await interaction.editReply(`NBA profile could not complete: ${error.message}. No pick was posted.`);
    }
    return;
  }

  if (interaction.commandName === 'trends-board') {
    if (!trendsMember()) {
      await interaction.reply({ ephemeral: true, content: 'Use this command as a VIP member in the private Trends-tool search channel.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const board = await researchNbaBoard({ root: reviewQueueRoot,
        oddsKey: process.env.ODDS_API_KEY, bdlKey: process.env.BDL_NBA_API_KEY,
        team: interaction.options.getString('team', true),
        stat: interaction.options.getString('stat') || 'all',
        minHitRate: (interaction.options.getInteger('minimum') || 80) / 100 });
      await sendTrendDm(interaction, boardBlocks(board, 'NBA'));
    } catch (error) {
      console.warn('NBA Trends-tool board held:', error.message);
      await interaction.editReply(`NBA board could not complete: ${error.message}. No pick was posted.`);
    }
    return;
  }

  if (interaction.commandName === 'trends-board-other') {
    if (!trendsMember()) {
      await interaction.reply({ ephemeral: true, content: 'Use this command as a VIP member in the private Trends-tool search channel.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const board = await researchMultiSportBoard({ root: reviewQueueRoot,
        oddsKey: process.env.ODDS_API_KEY,
        sport: interaction.options.getString('sport', true),
        team: interaction.options.getString('team', true),
        minHitRate: (interaction.options.getInteger('minimum') || 80) / 100 });
      await sendTrendDm(interaction, boardBlocks(board, interaction.options.getString('sport', true)));
    } catch (error) {
      console.warn('Multi-sport Trends-tool board held:', error.message);
      await interaction.editReply(`Current matchup board could not complete: ${error.message}. No pick was posted.`);
    }
    return;
  }

  if (interaction.commandName === 'trends-nba') {
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID ||
        interaction.channelId !== '1571285899717771365' ||
        (!isAdministrator(interaction) &&
         ![...vipRoleIds()].some(id => interaction.member?.roles?.cache?.has(id) || interaction.member?.roles?.includes?.(id)))) {
      await interaction.reply({ ephemeral: true, content: 'Use this command as a VIP member in the private Trends-tool search channel.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const query = {
        team: interaction.options.getString('team', true),
        player: interaction.options.getString('player', true),
        stat: interaction.options.getString('stat', true),
        side: interaction.options.getString('side') || 'over',
        line: interaction.options.getNumber('line')
      };
      const result = await researchNba({ root: reviewQueueRoot,
        oddsKey: process.env.ODDS_API_KEY, bdlKey: process.env.BDL_NBA_API_KEY, ...query });
      await sendTrendDm(interaction, nbaResult(result));
      try {
        await recordTrendSearch({ root: reviewQueueRoot, userId: interaction.user.id,
          query: { sport: 'NBA', player: result.player, stat: result.stat,
            side: result.side, line: result.line } });
      } catch (error) { console.warn('NBA Trends-tool search evidence unavailable:', error); }
    } catch (error) {
      console.warn('NBA Trends-tool member search held:', error.message);
      await interaction.editReply(`NBA search could not complete: ${error.message}. No pick was posted.`);
    }
    return;
  }

  if (interaction.commandName === 'trends-live') {
    if (!trendsMember()) {
      await interaction.reply({ ephemeral: true, content: 'Use this command as a VIP member in the private Trends-tool search channel.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    await replyToLiveTrendSearch(interaction, {
      root: reviewQueueRoot, apiKey: process.env.ODDS_API_KEY,
      sport: interaction.options.getString('sport', true),
      team: interaction.options.getString('team', true),
      player: interaction.options.getString('player', true),
      stat: interaction.options.getString('stat', true),
      side: 'over', line: interaction.options.getNumber('line')
    });
    return;
  }

  if (interaction.commandName === 'trends-nfl') {
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID ||
        interaction.channelId !== '1571285899717771365' ||
        (!isAdministrator(interaction) &&
         ![...vipRoleIds()].some(id => interaction.member?.roles?.cache?.has(id) || interaction.member?.roles?.includes?.(id)))) {
      await interaction.reply({ ephemeral: true, content: 'Use this command as a VIP member in the private Trends-tool search channel.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const year = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric' }).format(new Date()));
      const month = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'numeric' }).format(new Date()));
      const result = await researchNflTrend({
        player: interaction.options.getString('player', true),
        stat: interaction.options.getString('stat', true),
        side: interaction.options.getString('side', true),
        line: interaction.options.getNumber('line', true),
        alternateLines: [interaction.options.getNumber('alternate_1'), interaction.options.getNumber('alternate_2')]
          .filter(value => value !== null),
        season: month >= 7 ? year : year - 1
      });
      const teamAbbr = result.context?.roster?.team || result.lastRecordedTeam;
      const teamName = require('./trends/nfl-auto').TEAM_NAMES[teamAbbr]?.split(' ').at(-1);
      if (!teamName) throw new Error('Verified team unavailable');
      // Keep the requested side and alternate thresholds in the historical card.
      if (!(result.analysis.l20?.sample >= MIN_OBSERVED_GAMES))
        return interaction.editReply('too few completed games for this trend.');
      await sendTrendDm(interaction, formatNflTrend({...result, lastRecordedTeam:teamAbbr+' '+teamName}));
      try {
        await recordTrendSearch({ root: reviewQueueRoot, userId: interaction.user.id,
          query: { sport: 'NFL', player: result.player, stat: result.stat, side: result.side, line: result.line } });
      } catch (error) { console.warn('Trends-tool search evidence unavailable:', error); }
    } catch (error) {
      console.warn('Trends-tool NFL search unavailable:', error);
      await interaction.editReply('That NFL research is unavailable right now. Check the full player name or try again after the source feed recovers.');
    }
    return;
  }

  if (interaction.commandName === 'trends-research') {
    if (!trendsMember()) {
      await interaction.reply({ flags: 64, content: 'VIP Trends-tool only.' });
      return;
    }
    await interaction.reply({ flags: 64,
      content: 'Use /prop for current, roster-checked research sent to your DMs.' });
    return;
  }

  if (interaction.commandName === 'trends-market') {
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID ||
        interaction.channelId !== '1571285899717771365' || !isAdministrator(interaction)) {
      await interaction.reply({ ephemeral: true, content: 'Current-market research is available to KBH administrators in the private Trends-tool search channel.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const query = {
        sport: interaction.options.getString('sport', true), team: interaction.options.getString('team', true),
        player: interaction.options.getString('player', true), stat: interaction.options.getString('stat', true),
        side: interaction.options.getString('side', true), line: interaction.options.getNumber('line', true)
      };
      const result = await researchCurrentMarket({ root: reviewQueueRoot, apiKey: process.env.ODDS_API_KEY, ...query });
      let history = 'Historical comparison unavailable from the source right now.';
      try {
        let analysis;
        if (query.sport === 'NFL') {
          const date = new Date();
          const year = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric' }).format(date));
          const month = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', month: 'numeric' }).format(date));
          analysis = (await researchNflTrend({ ...query, season: month >= 7 ? year : year - 1 })).analysis;
        } else analysis = (await researchFreeLeagueTrend({ sport: query.sport, name: query.player,
          stat: query.stat, side: query.side, line: query.line })).analysis;
        history = `Historical season ${analysis.season.hits}/${analysis.season.sample} · L5 ${analysis.l5.hits}/${analysis.l5.sample} · L10 ${analysis.l10.hits}/${analysis.l10.sample} · L20 ${analysis.l20.hits}/${analysis.l20.sample}.`;
      } catch (error) { console.warn('Trends-tool current-market history unavailable:', error.message); }
      const offers = result.offers.length ? result.offers.map(row =>
        `${row.sportsbook}: ${row.odds > 0 ? '+' : ''}${row.odds} (market updated ${row.updatedAt})`).join('\n') :
        'No fresh matching alternate offer was returned for that exact player, side and line.' +
        (result.otherLines.length ? ` Other fresh lines for this player/side (not the requested line): ` +
          result.otherLines.map(row => `${row.line} ${row.odds > 0 ? '+' : ''}${row.odds} at ${row.sportsbook}`).join('; ') + '.' :
          ' No fresh offers for this player and side were returned in that market.');
      await sendTrendDm(interaction,
        `**Trends-tool · private market research**\n${result.event.away_team} at ${result.event.home_team} · ${result.event.commence_time}\n` +
        `${query.player}: ${query.side} ${query.line} ${query.stat.replaceAll('_', ' ')}\n${offers}\n${history}\n` +
        `Checked ${result.fetchedAt}. Odds source: The Odds API. Historical counts are descriptive, not a probability. ` +
        `Game-day player availability is unverified. Research only; no pick or member post was made.`);
    } catch (error) {
      console.warn('Trends-tool current-market research unavailable:', error.message);
      await interaction.editReply(`Current-market research could not complete: ${error.message}. No pick or member post was made.`);
    }
    return;
  }

  if (interaction.commandName === 'trends-combo') {
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID ||
        interaction.channelId !== '1571285899717771365' ||
        (!isAdministrator(interaction) &&
         ![...vipRoleIds()].some(id => interaction.member?.roles?.cache?.has(id) || interaction.member?.roles?.includes?.(id)))) {
      await interaction.reply({ ephemeral: true, content: 'Use this command as a VIP member in the private Trends-tool search channel.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const rawLegs = ['leg_1', 'leg_2', 'leg_3', 'leg_4']
        .map(key => interaction.options.getString(key)).filter(Boolean);
      const result = await recordTrendCombo({ root: reviewQueueRoot,
        userId: interaction.user.id, rawLegs });
      if (rawLegs.every(leg => String(leg).trim().toUpperCase().startsWith('NBA|')) &&
          process.env.BDL_NBA_API_KEY && process.env.ODDS_API_KEY) {
        try {
          const researched = await researchNbaCombo({ rawLegs, root: reviewQueueRoot,
            oddsKey: process.env.ODDS_API_KEY, bdlKey: process.env.BDL_NBA_API_KEY });
          const content = `${formatNbaCombo(researched)}\n` +
            `${result.distinctSearchers} distinct member(s) requested this exact combination today (Pacific).`;
          if (content.length > 1900) throw new Error('Combination report exceeds Discord message limit');
          await sendTrendDm(interaction, content);
        } catch (error) {
          await interaction.editReply(`Your exact combination was ${result.recorded ? 'recorded' : 'already counted'}, ` +
            `but current NBA research could not complete: ${error.message}. No combination was posted.`);
        }
      } else {
        await interaction.editReply({ content:
          `Your exact ${rawLegs.length}-leg combination was ${result.recorded ? 'recorded' : 'already counted'} for ${result.serviceDate} Pacific. ` +
          `${result.distinctSearchers} distinct member(s) requested this combination today. ` +
          `Current combined NBA research applies only to NBA legs. Other leagues remain interest tracking while their data is verified. ` +
          `Historical hit rates do not predict a combination's chance. No parlay was posted.`,
          allowedMentions: { parse: [] } });
      }
    } catch (error) {
      await interaction.editReply(`Could not record the combination: ${error.message}. Use SPORT|TEAM|PLAYER|STAT|OVER/UNDER|LINE for each leg. No parlay was posted.`);
    }
    return;
  }

  if (interaction.commandName === 'hub-help') {
    await interaction.reply({
      ephemeral: true,
      content: 'Use `/preview-pick` to review a numbered, formatted post privately. Once Kobe has approved the exact line, odds, evidence, destination sport/channel, and image rights, a configured publisher can use `/publish-pick`. Administrators can use `/post-welcome-invite` to give current members an opt-in welcome DM. This bot posts as a bot, never as Kobe’s personal account.'
    });
    return;
  }

  if (interaction.commandName === 'hub-status') {
    if (!isPickApprover(interaction) && !isAdministrator(interaction)) {
      await interaction.reply({ ephemeral: true, content: 'Only Kobe or a server administrator can view bot status.' });
      return;
    }
    try {
      await interaction.reply({ ephemeral: true, content: await hubStatusText() });
    } catch (error) {
      console.error('Unable to build hub status:', error);
      await interaction.reply({ ephemeral: true, content: 'Unable to read current bot status. Check the Render logs before publishing.' });
    }
    return;
  }

  if (interaction.commandName === 'pick-audit') {
    if (!isPickApprover(interaction) && !isAdministrator(interaction)) {
      await interaction.reply({ ephemeral: true, content: 'Only Kobe or a server administrator can inspect the pick audit ledger.' });
      return;
    }
    await interaction.deferReply({ ephemeral: true });
    try {
      const timeline = await readAuditTimeline(interaction.options.getString('identifier', true));
      await interaction.editReply(auditTimelineText(timeline));
    } catch (error) {
      console.error('Unable to read pick audit timeline:', error);
      await interaction.editReply('The database audit timeline could not be read. Check the database connection before relying on this workflow.');
    }
    return;
  }

  if (interaction.commandName === 'approve-calendar-post') {
    await interaction.deferReply({ ephemeral: true });
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID || !calendarApproverIds.has(interaction.user.id)) {
      await interaction.editReply('Only Kobe or the KBH owner can approve calendar content.');
      return;
    }
    try {
      if (interaction.options.getBoolean('rights_confirmed', true) !== true) throw new Error('Confirm the facts, image rights and member consent before scheduling.');
      const slot = approvedSlot(interaction.options.getString('date', true), interaction.options.getString('slot', true));
      if (slot.kind === 'arbitrage' && Date.parse(slot.scheduledAt) - Date.now() > 45 * 60_000) {
        throw new Error('Arbitrage odds must be rechecked within 45 minutes of the slot.');
      }
      const xText = interaction.options.getString('x_text', true).trim();
      if (!xText.includes(DISCORD_INVITE_URL)) throw new Error('The X copy must send readers directly to the approved free Discord invite.');
      if (safeXPostLength(xText) > 280) throw new Error(`X copy is ${safeXPostLength(xText)} weighted characters; shorten the exact copy before approval.`);
      const attachment = interaction.options.getAttachment('story_image', true);
      if (attachment.contentType !== 'image/jpeg' || attachment.size > 5 * 1024 * 1024) throw new Error('Attach a JPEG no larger than 5 MB.');
      const imageResponse = await fetch(attachment.url, { signal: AbortSignal.timeout(15000) });
      if (!imageResponse.ok) throw new Error('Discord image could not be downloaded.');
      const bytes = Buffer.from(await imageResponse.arrayBuffer());
      if (bytes.length > 5 * 1024 * 1024) throw new Error('Image exceeds 5 MB.');
      const result = await submitApprovedCalendar({ slot, xText, bytes, approvedBy: interaction.user.id,
        evidence: interaction.options.getString('evidence', true).trim(), triggerType: 'approved_calendar_post' });
      if (result.status === 409) {
        await interaction.editReply(`Slot ${slot.id} already exists. Check /calendar-status before changing anything; no duplicate was queued.`);
      } else {
        await interaction.editReply(`Approved ${slot.id} for ${slot.scheduledAt} (Pacific slot ${slot.time}). X and Instagram Story are queued separately. Check /calendar-status for each receipt.`);
      }
    } catch (error) {
      console.error('Calendar approval needs attention:', error.message);
      await interaction.editReply(error.message || 'Calendar approval failed. No post was confirmed.');
    }
    return;
  }

  if (interaction.commandName === 'calendar-status') {
    await interaction.deferReply({ ephemeral: true });
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID || !calendarApproverIds.has(interaction.user.id)) {
      await interaction.editReply('Only Kobe or the KBH owner can inspect calendar receipts.');
      return;
    }
    try {
      const secret = process.env.FREE_PICK_SITE_PUBLISH_SECRET;
      if (!secret) throw new Error('Calendar publisher credential is not configured.');
      const origin = (process.env.FREE_PICK_SITE_PUBLISH_URL || 'https://bettinghub-publisher.kobedirwin.workers.dev').replace(/\/$/, '');
      const response = await auditedFetch(`${origin}/api/calendar/approved`, { headers: { authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(10000) },
        { service: 'cloudflare-worker', endpointClass: '/api/calendar/approved', callerComponent: 'bot/index', triggerType: 'calendar_receipt' });
      if (!response.ok) throw new Error(`Calendar receipts unavailable (${response.status}).`);
      const { posts = [] } = await response.json();
      await interaction.editReply(posts.length
        ? posts.slice(0, 12).map(post => `${post.id}: X ${post.xState}${post.xPostId ? ` (${post.xPostId})` : ''}; IG ${post.igState}${post.igMediaId ? ` (${post.igMediaId})` : ''}${post.xError || post.igError ? ' · review held state' : ''}`).join('\n').slice(0, 1900)
        : 'No approved calendar posts are queued. Free Picks still use their existing publisher.');
    } catch (error) {
      await interaction.editReply(error.message || 'Calendar receipts could not be read.');
    }
    return;
  }

  if (interaction.commandName === 'edit-calendar-caption') {
    await interaction.deferReply({ ephemeral: true });
    if (interaction.guildId !== process.env.DISCORD_GUILD_ID || !calendarApproverIds.has(interaction.user.id)) {
      await interaction.editReply('Only Kobe or the KBH owner can edit calendar captions.');
      return;
    }
    try {
      if (interaction.options.getBoolean('reviewed', true) !== true) throw new Error('Review and approve the replacement copy first.');
      const id = interaction.options.getString('post_id', true).trim();
      const xText = interaction.options.getString('x_text', true).trim();
      if (!/^cal-\d{8}-[a-z]{3}\d{4}$/.test(id) || !xText.includes(DISCORD_INVITE_URL) || safeXPostLength(xText) > 280)
        throw new Error('Use a valid calendar ID and X copy within 280 weighted characters with the direct Discord invite.');
      const secret = process.env.FREE_PICK_SITE_PUBLISH_SECRET;
      if (!secret) throw new Error('Calendar publisher credential is not configured.');
      const origin = (process.env.FREE_PICK_SITE_PUBLISH_URL || 'https://bettinghub-publisher.kobedirwin.workers.dev').replace(/\/$/, '');
      const headers = { authorization: `Bearer ${secret}` };
      const statusResponse = await auditedFetch(`${origin}/api/calendar/approved`, { headers, signal: AbortSignal.timeout(10000) },
        { service: 'cloudflare-worker', endpointClass: '/api/calendar/approved', callerComponent: 'bot/index', triggerType: 'calendar_caption_read', workflowId: id });
      if (!statusResponse.ok) throw new Error(`Calendar status unavailable (${statusResponse.status}).`);
      const { posts = [] } = await statusResponse.json();
      const current = posts.find(post => post.id === id);
      if (!current) throw new Error('Calendar post not in the recent queue; no copy changed.');
      if (current.xState !== 'approved' || current.igState !== 'approved') throw new Error('A platform has started or held this post; its caption is locked.');
      if (current.xText === xText) throw new Error('That is already the queued caption.');
      const editResponse = await auditedFetch(`${origin}/api/calendar/caption`, {
        method: 'PATCH', headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ id, expectedText: current.xText, xText, approvedBy: interaction.user.id }),
        signal: AbortSignal.timeout(10000)
      }, { service: 'cloudflare-worker', endpointClass: '/api/calendar/caption', callerComponent: 'bot/index', triggerType: 'calendar_caption_edit', workflowId: id });
      const receipt = await editResponse.json().catch(() => ({}));
      if (!editResponse.ok) throw new Error(`Caption edit held (${editResponse.status}): ${receipt.error || 'Refresh /calendar-status'}`);
      await interaction.editReply(`${id} X caption updated and approved by you. The Story artwork is unchanged. Check /calendar-status before its slot.`);
    } catch (error) {
      await interaction.editReply(error.message || 'Caption edit failed; no change confirmed.');
    }
    return;
  }

  if (interaction.commandName === 'post-welcome-invite') {
    await interaction.deferReply({ ephemeral: true });
    if (!isAdministrator(interaction)) {
      await interaction.editReply('Only a server administrator can post the member welcome invite.');
      return;
    }
    if (!welcomeChannelId) {
      await interaction.editReply('Set WELCOME_CHANNEL_ID in .env before posting the member welcome invite.');
      return;
    }
    try {
      const channel = await client.channels.fetch(welcomeChannelId);
      if (!channel?.isTextBased()) throw new Error('WELCOME_CHANNEL_ID is not a text channel.');
      await channel.send(buildWelcomeInvite(welcomeRoleId));
      await interaction.editReply(`Welcome invite posted to ${channel}.`);
    } catch (error) {
      console.error(error);
      const message = error instanceof Error ? error.message : 'Unable to post the member welcome invite.';
      await interaction.editReply(message);
    }
    return;
  }

  if (interaction.commandName === 'welcome-refresh') {
    await interaction.deferReply({ ephemeral: true });
    if (!isAdministrator(interaction) || interaction.guildId !== process.env.DISCORD_GUILD_ID) {
      await interaction.editReply('Only a KBH server administrator can refresh the welcome pin.');
      return;
    }
    try {
      const receipt = await refreshPinnedWelcome(interaction.guild);
      await interaction.editReply(`Updated the existing pinned welcome in <#${receipt.channelId}>.`);
    } catch (error) {
      await interaction.editReply(error.message || 'Welcome refresh failed.');
    }
    return;
  }

  if (interaction.commandName === 'post-support-info') {
    await interaction.deferReply({ ephemeral: true });
    if (!canPostSupportInfo(interaction)) {
      await interaction.editReply('You need the Manage Channels permission to post the support message.');
      return;
    }
    try {
      const channel = interaction.options.getChannel('channel', true);
      if (!channel.isTextBased()) throw new Error('Choose a text channel for support.');
      await channel.send({
        content: 'Need help with payment or Discord access? Send your issue here and we’ll help.\n\nNever send card details, passwords, login codes, or crypto information.'
      });
      await interaction.editReply(`Support message posted to ${channel}. Pin it from Discord to keep it at the top.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to post the support message.';
      await interaction.editReply(message);
    }
    return;
  }

  if (!isPublisher(interaction)) {
    await interaction.reply({ ephemeral: true, content: 'You are not authorized to publish or preview picks with this bot.' });
    return;
  }

  if (interaction.commandName === 'publish-trends' && !isPickApprover(interaction)) {
    await interaction.reply({ ephemeral: true, content: 'Only Kobe can post a trends sheet to the private approval channel.' });
    return;
  }

  if (interaction.commandName === 'publish-pick' && !isPickApprover(interaction)) {
    await interaction.reply({ ephemeral: true, content: 'Only Kobe can make the final approved pick post.' });
    return;
  }

  if (interaction.commandName === 'publish-recap' && !isPickApprover(interaction)) {
    await interaction.reply({ ephemeral: true, content: 'Only Kobe can publish a recap after reviewing the emailed results.' });
    return;
  }

  if (interaction.commandName === 'publish-pick' && await pickWorkflowPaused()) {
    await interaction.reply({ ephemeral: true, content: 'The pick workflow is paused. No member-facing post was made.' });
    return;
  }

  try {
    if (interaction.commandName === 'preview-trends' || interaction.commandName === 'publish-trends') {
      await interaction.deferReply({ ephemeral: true });
      const report = await generateTrendReport({
        league: interaction.options.getString('league', true),
        date: interaction.options.getString('date', true)
      });
      const output = await saveTrendReport(report);
      const embeds = reportEmbeds(report);
      if (interaction.commandName === 'preview-trends') {
        await interaction.editReply({ content: `Private research preview saved to ${output}.`, embeds });
        return;
      }
      const channelId = trendsChannelMap.get(report.leagueId);
      if (!channelId) {
        throw new Error(`No approved trends channel is configured for ${report.league}. Set TRENDS_CHANNEL_MAP.`);
      }
      const channel = await approvedTextChannel(channelId);
      for (const embed of embeds) await channel.send({ embeds: [embed] });
      await interaction.editReply(`Private ${report.league} trends sheet posted to ${channel} and saved to durable storage.`);
      return;
    }

    if (interaction.commandName === 'grade-pick') {
      const result = interaction.options.getString('result', true);
      const source = interaction.options.getString('result_source', true);
      const outcome = interaction.options.getString('outcome') || '';
      const pickId = interaction.options.getString('pick_id', true);
      await recordGradeAttempt({
        pickId,
        result: null,
        status: 'STARTED',
        provider: 'manual',
        sourceReference: source,
        actorType: 'discord_user',
        actorId: interaction.user.id
      });
      const updated = await updateOfficialPick(pickId, {
        result,
        status: result === 'PENDING' ? 'PENDING' : 'GRADED',
        score_or_outcome: outcome,
        result_verified_source: source,
        result_verified_at: new Date().toISOString(),
        graded_by: interaction.user.id
      });
      const net = netUnitsFor(updated);
      if (net !== null) await updateOfficialPick(pickId, { net_units: net });
      await recordGradeAttempt({
        pickId,
        result,
        status: result === 'PENDING' ? 'PENDING' : 'GRADED',
        provider: 'manual',
        sourceReference: source,
        snapshot: { outcome },
        actorType: 'discord_user',
        actorId: interaction.user.id
      });
      await interaction.reply({
        ephemeral: true,
        content: `${updated.pick_id} recorded as ${result}. Its recap net units will be calculated from the exact published odds and units risked.`
      });
      return;
    }

    const isRecap = interaction.commandName === 'preview-recap' || interaction.commandName === 'publish-recap';
    const attachment = interaction.options.getAttachment('image');
    if (isRecap) {
      await interaction.deferReply({ ephemeral: true });
      const date = interaction.options.getString('date', true);
      const workflowGroups = await Promise.all(recapApprovalWorkflows.map(async (workflow) => ({
        workflow, groups: await cachedRecapGroups(date, workflow.config)
      })));
      if (!workflowGroups.some((entry) => entry.groups.length)) throw new Error('No published writeup or exclusive wagers were found for that date.');
      if (interaction.commandName === 'preview-recap') {
        await interaction.editReply({ content: 'Private capper-format preview; unresolved results are not eligible for posting.',
          files: [{ attachment: Buffer.from(workflowGroups.filter((entry) => entry.groups.length)
            .map((entry) => `${entry.workflow.label.toUpperCase()} RECAPS\n\n${entry.groups.map((group) => group.body).join('\n\n')}`).join('\n\n')), name: 'recap-preview.txt' }] });
        return;
      }
      // This command queues review only. No path bypasses the exact-card button approval.
      for (const entry of workflowGroups) if (entry.groups.length) await entry.workflow.engine.prepare(entry.groups);
      const channels = workflowGroups.filter((entry) => entry.groups.length)
        .map((entry) => `<#${entry.workflow.config.review_channel_id}>`).join(' and ');
      await interaction.editReply(`Recap approval cards are ready in ${channels}. Kobe must approve each card before it reaches its member recap channel. Optional images/custom channels are not used by this verified recap flow.`);
      return;
    }

    const pickOptions = optionsFrom(interaction);
    if (!isSupportedSportPick({ analysis: { extraction: { sport: pickOptions.sport, league: pickOptions.league } } })) {
      throw new Error('Only supported major-sport picks can be published. Set a supported sport and league.');
    }
    const pickId = makePickId({ sport: pickOptions.sport, pickNumber: pickOptions.pickNumber });
    const embed = buildPickEmbed({ ...pickOptions, pickId });
    if (interaction.commandName === 'preview-pick') {
      await interaction.reply({ ephemeral: true, embeds: [embed] });
      return;
    }

    const manualPacket = {
      analysis: { extraction: {
        sport: pickOptions.sport,
        league: pickOptions.league,
        event: pickOptions.event
      } }
    };
    const timing = await upcomingEventStatus(manualPacket);
    if (timing.status !== 'UPCOMING') {
      throw new Error('This pick was not verified as an upcoming supported-sport game scheduled today. No post was made.');
    }

    const channel = await destinationFor(interaction, defaultChannelId, pickOptions.sport.toLowerCase());
    if (channel.id === freePickChannelId) await enforceDailyFreePickLimit();
    await postAndLogOfficialPick({
      channel,
      payload: { embeds: [embed] },
      entry: {
        pick_id: pickId,
        operating_date: pacificOperatingDate(),
        event: pickOptions.event,
        sport: pickOptions.sport,
        league: pickOptions.league,
        market: pickOptions.publishedLine,
        selection: pickOptions.pick,
        published_line: pickOptions.publishedLine,
        published_odds_american: pickOptions.publishedOdds,
        units_risked: pickOptions.unitsRisked,
        source_name: pickOptions.sourceUrl || '',
        published_by: interaction.user.id,
        published_at: new Date().toISOString(),
        destination: `#${channel.name || channel.id}`,
        status: 'PUBLISHED',
        result: 'PENDING',
        notes: 'Published with /publish-pick.'
      }
    });
    if (channel.id === freePickChannelId) {
      await freePickDelivery.remember({
        ...canonicalFreePacket({ pick_id: pickId, sport: pickOptions.sport, league: pickOptions.league,
          event: pickOptions.event, selection: pickOptions.pick, published_line: String(pickOptions.publishedLine),
          published_odds_american: String(pickOptions.publishedOdds), units_risked: String(pickOptions.unitsRisked) }),
        analysis: { extraction: {
          sport: pickOptions.sport, league: pickOptions.league, event: pickOptions.event,
          selection: pickOptions.pick, line: String(pickOptions.publishedLine),
          odds_american: String(pickOptions.publishedOdds), units: String(pickOptions.unitsRisked),
          source_claims: pickOptions.evidence.split(/\n/).map((line) => line.replace(/^\s*[-•]\s*/, '').trim()).filter(Boolean)
        } }
      });
      void freePickDelivery.run().catch(() => console.error('Manual Free Pick delivery recovery needs attention.'));
    }
    await interaction.reply({ ephemeral: true, content: `Published to ${channel}.${channel.id === freePickChannelId ? ' Website/X delivery queued with automatic recovery.' : ''}` });
  } catch (error) {
    console.error(error);
    const message = error instanceof Error ? error.message : 'Unable to process this pick.';
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({ ephemeral: true, content: message });
    } else {
      await interaction.reply({ ephemeral: true, content: message });
    }
  }
});

async function start() {
  await initializeAuditStore();
  await registerCommandsOnStart();
  await client.login(process.env.DISCORD_TOKEN);
}

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('Cloud worker stopping; durable delivery receipts are retained.');
  for (const timer of [xMonitorIntervalTimer, xMonitorStopTimer, xMonitorDailyTimer,
    instagramMemeDiscoveryTimer,
    trendsTimer, trendsInboxTimer, freeRecapTimer, freePickDeliveryTimer, freePickResultReplyTimer, injuryTimer,
    telegramTimer, telegramStopTimer, telegramDailyTimer]) {
    if (timer) clearTimeout(timer);
  }
  // Leave enough time for Discord receipt writes before Render's forced stop.
  const deadline = setTimeout(() => process.exit(0), 25000);
  try { await Promise.all([injuryDelivery?.stop(), telegramReader?.stop(), arbitragePaperMonitor?.stop(), ...recapApprovalWorkflows.map((workflow) => workflow.engine.stop())]); }
  catch { console.error('Cloud drain interrupted; uncertain sends will be reconciled on restart.'); }
  while (xCollectionInProgress || trendsPublicationInProgress || trendsInboxInProgress || freeRecapInProgress) {
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  client.destroy();
  await closeAuditStore().catch(() => {});
  clearTimeout(deadline);
  process.exit(0);
}
process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());

start().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

// Exported for integration checks without logging the bot in.
module.exports = { commands };
