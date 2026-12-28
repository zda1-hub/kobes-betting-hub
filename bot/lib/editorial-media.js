'use strict';

const sharp = require('sharp');
const { auditedFetch } = require('../../pipeline/api-client');
const { day } = require('./editorial');

const sports = {
  nba: 'basketball', wnba: 'basketball', nfl: 'football', nhl: 'hockey',
  mlb: 'baseball', 'college-football': 'football', 'mens-college-basketball': 'basketball'
};
const plain = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g,' ').trim();

function eligible(rows, date) {
  const picks = new Map();
  for (const r of rows) {
    if (!['W','L'].includes(r.outcome) || r.date !== date) continue;
    const event = String(r.result_verified_source).match(/^(?:Verified final result: )?https:\/\/www\.espn\.com\/([a-z-]+)\/game\/_\/gameId\/(\d+)(?:$| \| )/);
    const player = String(r.score_or_outcome).match(/^([\p{L} .’'-]+): \d/u)?.[1];
    if (!event || !Object.hasOwn(sports,event[1]) || !player || !plain(player).includes(' ')) continue;
    const id = event[2] + ':' + plain(player);
    if (!picks.has(id)) picks.set(id, { player, league:event[1], event:event[2], wins:0 });
    if (r.outcome === 'W') picks.get(id).wins++;
  }
  return [...picks.values()].sort((a,b) => b.wins-a.wins).slice(0,3);
}

// A pick date alone is not proof the athlete played that day.
function participatingTeam(summary, pick, date) {
  const game = summary?.header?.competitions?.[0];
  if (String(game?.id) !== pick.event || !game.status?.type?.completed ||
      !Number.isFinite(Date.parse(game.date)) || day(game.date) !== date) return;
  const teams = new Set();
  for (const group of summary.boxscore?.players || []) {
    for (const stat of group.statistics || []) {
      for (const a of stat.athletes || []) {
        if (plain(a.athlete?.displayName) !== plain(pick.player) || a.didNotPlay !== false) continue;
        if (a.stats?.some(s => parseFloat(s)>0)) teams.add(group.team?.displayName);
      }
    }
  }
  if (teams.size === 1) return [...teams][0];
}

function photo(pages, pick) {
  const results = [];
  for (const page of Object.values(pages || {})) {
    const img = page.imageinfo?.[0];
    const license = img?.extmetadata?.LicenseShortName?.value;
    const desc = String(img?.extmetadata?.ImageDescription?.value || '').replace(/<[^>]*>/g,' ');
    const text = ' '+plain(page.title+' '+desc)+' ';
    const courtPlay=sports[pick.league]==='basketball' && /\b(sets a screen|dunks?|layup|lay up|free throw|three pointer|jump shot|rebound)\b/.test(text);
    if (!text.includes(' '+plain(pick.player)+' ') || (!courtPlay&&!text.includes(' '+sports[pick.league]+' ') &&
        !text.includes(' '+pick.league+' '))) continue;
    if (/\b(headshot|portrait|watermark|collage|signature|ai generated|press conference|illustration|rendering|drawing)\b/.test(text)) continue;
    if (!courtPlay && !/\b(dunk\w*|dribbl\w*|shoot\w*|defend\w*|tackl\w*|celebrat\w*|layup|lay up|rebound\w*|pass\w*|rush\w*|batting|pitching|touchdown|game|match|playing|in action)\b/.test(text)) continue;
    if (!/^(?:CC BY(?:-SA)? [1-4]\.0|CC0(?: 1\.0)?|Public domain)$/.test(license)) continue;
    if (img.mime !== 'image/jpeg' || !(img.width>=640 && img.height>=480 && img.size>0 && img.size<=8000000)) continue;
    const url=String(img.url).split('?')[0];
    if (!/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/[a-f0-9]\/[a-f0-9]{2}\/[^/?#]+\.jpe?g$/i.test(url)) continue;
    results.push({ url, license, page:'https://commons.wikimedia.org/wiki/'+encodeURIComponent(page.title), index:page.index });
  }
  return results.sort((a,b)=>a.index-b.index)[0];
}

async function candidate(rows,date,{ fetchImpl=fetch, signal=AbortSignal.timeout(15000) }={}) {
  async function load(url,service) {
    const response = await auditedFetch(url,{
      headers:{Accept:'application/json',...(service==='wikimedia'?{'User-Agent':'KBHEditorial/1.0 (https://kobesbettinghub.com/)'}:{})},
      redirect:'error', signal:AbortSignal.any([signal,AbortSignal.timeout(4500)])
    },{service,callerComponent:'bot/lib/editorial-media',triggerType:'private_recap_review'},fetchImpl);
    if (!response.ok) throw Error('Photo lookup unavailable');
    return response.json();
  }
  const games = new Map();
  for (const pick of eligible(rows,date)) {
    if (signal.aborted) return;
    const url='https://site.api.espn.com/apis/site/v2/sports/'+sports[pick.league]+'/'+pick.league+'/summary?event='+pick.event;
    if (!games.has(url)) games.set(url,await load(url,'espn'));
    const summary=games.get(url);
    const team=participatingTeam(summary,pick,date);
    if (!team) continue;
    const params=new URLSearchParams({action:'query',generator:'search',gsrsearch:'"'+pick.player+'" filetype:bitmap',gsrnamespace:6,gsrlimit:8,prop:'imageinfo',iiprop:'url|mime|size|extmetadata',iiextmetadatafilter:'LicenseShortName|ImageDescription',format:'json'});
    const data=await load('https://commons.wikimedia.org/w/api.php?'+params.toString().replaceAll('+','%20'),'wikimedia');
    const file=photo(data.query?.pages,pick);
    if (file) return {credit:file.page,license:file.license,media:{
      type:'PHOTO',player:pick.player,team,source_url:file.url,
      why_chosen:pick.wins?'Cashed a graded play yesterday':'Featured in yesterday’s graded plays'
    }};
  }
}

// Use the original approved PNG only. Never transmit it to a paid conversion API.
async function verifyCutout(file,fetchImpl=fetch) {
  const error = new Error('Attach a transparent player PNG under 8 MB from Discord.');
  if (!file || !/^https:\/\/cdn\.discordapp\.com\/attachments\/\d+\/\d+\/[^/]+\.png(?:\?|$)/i.test(file.url) ||
      !(file.size > 0 && file.size <= 8000000)) throw error;
  const res=await fetchImpl(file.url,{redirect:'error',signal:AbortSignal.timeout(8000)});
  if (!res.ok || Number(res.headers.get('content-length'))!==file.size) throw error;
  const png=sharp(Buffer.from(await res.arrayBuffer()),{limitInputPixels:24000000});
  const meta=await png.metadata();
  if (meta.format!=='png' || !meta.hasAlpha || meta.pages>1) throw error;
  const alpha=(await png.stats()).channels.at(-1);
  if (alpha.min!==0 || alpha.max!==255) throw error;
  return file.url;
}

module.exports={candidate,verifyCutout,eligible,participatingTeam,photo};
