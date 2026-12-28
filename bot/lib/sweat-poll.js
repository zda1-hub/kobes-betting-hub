const { auditedFetch } = require('../../pipeline/api-client');

const OPENER = "who y’all got tonight? vote below.\ndrop your game and what you’re sweating. keep vip plays in vip.";
const feeds = { NFL: 'football/nfl', CFP: 'football/college-football', NBA: 'basketball/nba' };
const hour = 3600000;
const phoenix = time => new Date(time - 7 * hour).toISOString();
const quiet = { parse: [] };

async function load(league, day) {
  const url = 'https://site.api.espn.com/apis/site/v2/sports/' + feeds[league] +
    '/scoreboard?dates=' + day.replaceAll('-', '') + '&limit=100' + (league === 'CFP' ? '&groups=80' : '');
  const res = await auditedFetch(url, { signal: AbortSignal.timeout(9000) },
    { service: 'espn', callerComponent: 'bot/lib/sweat-poll', triggerType: 'daily_poll' });
  if (!res.ok) throw Error('ESPN ' + res.status);
  const { events } = await res.json();
  if (!Array.isArray(events)) throw Error('Missing ESPN schedule');
  return events;
}

function games(league, events, now) {
  const day = phoenix(now).slice(0, 10);
  const result = [];
  for (const event of events) {
    const game = event?.competitions?.[0];
    const start = Date.parse(event?.date);
    if (!game || !event.id || !Number.isFinite(start) || start <= now ||
        phoenix(start).slice(0, 10) !== day || +phoenix(start).slice(11, 13) < 16 ||
        +phoenix(start).slice(11, 13) > 21) continue;
    const statuses = [game.status?.type, event.status?.type].filter(Boolean);
    if (!statuses.length || statuses.some(s => s.state !== 'pre' || s.completed || s.name !== 'STATUS_SCHEDULED')) continue;
    const notes = [event.name, game.headline, ...(game.notes || []).map(n => n.headline)].join(' ');
    if (league === 'CFP' && !/\b(college football playoff|cfp)\b/i.test(notes)) continue;
    const names = ['away', 'home'].map(side => game.competitors?.find(c => c.homeAway === side)?.team?.displayName);
    if (names.some(n => typeof n !== 'string' || !/^[\p{L}\p{N} .&’'()-]{2,55}$/u.test(n) ||
      /\b(tbd|winner|loser|to be determined)\b/i.test(n)) || names[0] === names[1]) continue;
    result.push({ league, start, names, id: String(event.id) });
  }
  return result;
}

function pollPayload({ names, start, league }, now) {
  return {
    nonce: 'sweat-' + phoenix(now).slice(0, 10), enforceNonce: true, allowedMentions: quiet,
    content: league + ' • <t:' + Math.floor(start / 1000) + ':t>',
    poll: { question: { text: names.join(' vs ') + ' • who wins tonight?' },
      answers: names.map(text => ({ text })), duration: Math.ceil((start - now) / hour) + 2,
      allowMultiselect: false, layoutType: 1 }
  };
}

async function pollDraft(now,scoreboard=load) {
  const date=phoenix(now).slice(0,10);
  const boards=await Promise.allSettled(Object.keys(feeds).map(async league =>
    games(league,await scoreboard(league,date),now).sort((a,b)=>a.start-b.start)));
  const game=boards.filter(x=>x.status==='fulfilled').flatMap(x=>x.value)[0];
  if(!game){
    if(boards.some(x=>x.status==='rejected'))throw Error('ESPN schedule unavailable');
    return;
  }
  const {content,poll}=pollPayload(game,now);
  return {status:'PENDING_APPROVAL',destination:'#game-day-sweat',event:game.id,
    start:new Date(game.start).toISOString(),poll,
    review_copy:content+'\n'+poll.question.text+'\n'+game.names.join('  /  ')};
}
module.exports={games,pollDraft,OPENER};
