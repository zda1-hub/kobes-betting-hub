const terms = 'card required · then $32.99/month unless canceled before trial ends';

function trialRow(placement) {
  const url = new URL('https://kobesbettinghub.com/join');
  url.search = new URLSearchParams({utm_source:'discord', utm_medium:'organic',
    utm_campaign:'jan31_vip', utm_content:placement});
  return {type:1, components:[{type:2, style:5, label:'Try VIP Free for 2 Days', url:url.href}]};
}

function withTrial(payload, placement) {
  const rows = payload.components || [];
  const row = trialRow(placement);
  if (rows.length >= 5 || rows.some(r => r.components?.some(b => b.url === row.components[0].url))) return payload;
  return {...payload, components:[...rows,row]};
}

const hub = 'https://discord.com/channels/1215407647155683358/';
const link = (label, url) => ({type:2,style:5,label,url});
const chat = () => link('Talk picks',hub+'1276995106779693088');
function refer(placement) {
  return link('Get my referral link','https://kobesbettinghub.com/refer?utm_source=discord&utm_medium=organic&utm_campaign=jan31_vip&utm_content='+placement);
}

function welcomePin() {
  return {
    content: [
      "**welcome to kobe’s betting hub 👋**",
      "start with the latest free pick. would you take it or pass? drop your line and why in <#1276995106779693088>.",
      "**want the rest of the card?** vip gets you the expert picks and writeups. 2 days free, card required. then $32.99/month unless you cancel before the trial ends.",
      "**got a friend who talks picks with you?** send them your personal referral link. eligible referrals earn $20 after their first $32.99 VIP payment and a 7 day review. trials don’t count. free members can refer after 7 days in the server. US 21+ only. terms apply.",
      "21+ only. no guarantees. keep vip picks out of free chats."
    ].join('\n\n'),
    components:[{type:1,components:[link('Free picks',hub+'1539061878062583848'),chat()]},
      {type:1,components:[...trialRow('welcome_pin').components,refer('welcome_referral')]}],
    allowedMentions:{parse:[]}
  };
}

function freeOffer(payload, channelId, freeId) {
  if (!freeId || channelId !== freeId) return payload;
  const result=withTrial(payload, 'free_pick');
  if (result===payload || freeId!=='1539061878062583848') return result;
  const row=result.components.at(-1);
  row.components.push(chat(),refer('free_pick_referral'));
  return result;
}

function previewText(page) {
  // Consume only the already redacted fields shown in the public table.
  const sample = page.find(p => p.stats.length && p.prop !== '—') || page.find(p => p.topics.length);
  const example = sample ? [sample.prop, sample.stats.length ? sample.breakdown : sample.topics.join(' + ')].join(' · ') : '';
  return [example, 'player and team names stay hidden here. VIP gets the full card and the reasoning behind each play.',
    '2 days free · '+terms].filter(Boolean).join('\n\n');
}

module.exports = {welcomePin, withTrial, freeOffer, previewText};
