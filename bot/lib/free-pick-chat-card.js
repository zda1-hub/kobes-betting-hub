const { DISCORD_INVITE_TEXT } = require('../../config/discord-invite.cjs');
const sharp = require('sharp');
const { escapeXml } = require('./instagram-story');
const { assertFreePickEligible, publicPickTerms, sourceEvidence } = require('./source-review');
const WIDTH = 1080, HEIGHT = 1920;
function wrap(text, limit) {
  const lines = []; let line = '';
  for (const word of String(text).trim().split(/\s+/)) {
    if ((line + ' ' + word).trim().length > limit && line) { lines.push(line); line = word; }
    else line = (line + ' ' + word).trim();
  }
  if (line) lines.push(line); return lines;
}
const DAILY_OPENERS = [
  "Babe, can I get money to go shopping?",
  "Babe, can you send me money for my nails?",
  "Babe, I need money for my hair appointment.",
  "Babe, can you fund my little shopping trip?",
  "Babe, can I get money for a new outfit?",
  "Babe, my nail appointment is tomorrow...",
  "Babe, can you send me some shopping money?",
  "Babe, I need my hair and nails done.",
  "Babe, can I get money for some new shoes?",
  "Babe, there's a sale. Can you send money?",
  "Babe, can you cover my beauty appointment?",
  "Babe, my shopping cart needs you.",
  "Babe, can I get money for a little self-care?",
  "Babe, I found an outfit. Can you send money?"
];
function dailyOpener(packet) {
  // Derive from the original pick day so recovery never changes its artwork.
  const idDate = String(packet.pick_id || '').match(/^(\d{4})(\d{2})(\d{2})-/);
  const date = packet.publishedDate || packet.operating_date || (idDate && `${idDate[1]}-${idDate[2]}-${idDate[3]}`);
  const day = Date.parse(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !Number.isFinite(day) || new Date(day).toISOString().slice(0,10) !== date) {
    throw new Error('Chat graphic needs the original pick date for its daily opener.');
  }
  const offset = Math.round((day - Date.parse('2026-10-15T00:00:00Z')) / 86400000);
  return DAILY_OPENERS[((offset % DAILY_OPENERS.length) + DAILY_OPENERS.length) % DAILY_OPENERS.length];
}
function chatCardCopy(packet) {
  assertFreePickEligible(packet);
  const terms = publicPickTerms(packet);
  if (terms.length !== 1) throw new Error('Chat graphic needs one approved Free Pick; do not omit parlay legs.');
  const evidence = sourceEvidence(packet).filter(Boolean);
  if (!evidence.length) throw new Error('Chat graphic needs an approved breakdown.');
  return { hook: dailyOpener(packet), reply: "Of course, babe.", term: terms[0], evidence: evidence.slice(0, 3) };
}
function chatCardSvg(packet) {
  const copy = chatCardCopy(packet);
  // All rows are laid out together; reduce type to fit long approved facts,
  // never truncate a wager or cut a statistical claim halfway through.
  let size = 46, rows;
  for (; size >= 30; size -= 2) {
    const chars = Math.floor(770 / (size * .54));
    rows = [
      ...wrap(copy.reply, chars).map(text => ({text, weight:400})), {gap:34},
      ...wrap(copy.term, Math.floor(chars * .92)).map(text => ({text,weight:700})), {gap:34},
      ...copy.evidence.flatMap(text => [...wrap('• ' + text, chars).map(text => ({text,weight:400})), {gap:22}])
    ];
    if (rows.reduce((sum,r) => sum+(r.gap || size*1.24),0) <= 862) break;
  }
  if (size < 30) throw new Error('Approved breakdown is too long for the chat card; needs editorial review.');
  let y = 360;
  const text = rows.map(row => { if(row.gap) { y += row.gap; return ''; }
    const out = `<text x="202" y="${y}" font-size="${size}" font-weight="${row.weight}">${escapeXml(row.text)}</text>`;
    y += size*1.24; return out; }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}">
  <defs><linearGradient id="blue" x2="0" y2="1"><stop stop-color="#32a1f1"/><stop offset="1" stop-color="#087ff2"/></linearGradient></defs>
  <rect width="1080" height="1920" fill="#f6f6f7"/>
  <g transform="translate(0 285)">
  <rect x="40" y="40" width="846" height="204" rx="62" fill="#e2e2e6"/>
  <path d="M70 190 Q75 240 46 264 Q95 249 113 226" fill="#e2e2e6"/>
  <g font-family="Arial, Helvetica, sans-serif" fill="#111">${wrap(copy.hook, 31).map((line, index) => `<text x="82" y="${113 + index * 66}" font-size="48">${escapeXml(line)}</text>`).join('')}</g>
  <rect x="158" y="280" width="880" height="${Math.max(880, y-280+28)}" rx="65" fill="url(#blue)"/>
  <path d="M1005 ${y-6} Q1005 ${y+46} 1050 ${y+64} Q1000 ${y+51} 980 ${y+25}" fill="#087ff2"/>
  <g font-family="Arial, Helvetica, sans-serif" fill="white">${text}</g>
  <text x="540" y="1272" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="23" fill="#555">KOBE'S BETTING HUB · FREE PICK</text>
  </g>
  <rect x="80" y="1685" width="920" height="145" rx="32" fill="#ff7900"/>
  <text x="540" y="1743" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="800" font-size="27" fill="#090909">JOIN THE FREE DISCORD</text>
  <text x="540" y="1802" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="900" font-size="43" fill="#090909">${DISCORD_INVITE_TEXT}</text>
  <text x="540" y="1885" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="21" fill="#777">21+ where permitted. Wager responsibly.</text>
  </svg>`;
}
async function renderFreePickChatCard(packet) { return sharp(Buffer.from(chatCardSvg(packet))).jpeg({quality:94,chromaSubsampling:'4:4:4'}).toBuffer(); }
module.exports = { WIDTH, HEIGHT, chatCardCopy, chatCardSvg, renderFreePickChatCard, dailyOpener, DAILY_OPENERS };
