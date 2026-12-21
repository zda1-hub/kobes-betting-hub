const terms = 'card required · then $32.99/month unless canceled before trial ends · 21+ | not a guarantee';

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

function freeOffer(payload, channelId, freeId) {
  return freeId && channelId === freeId ? withTrial(payload, 'free_pick') : payload;
}

function previewText(page) {
  // Consume only the already redacted fields shown in the public table.
  const sample = page.find(p => p.stats.length && p.prop !== '—') || page.find(p => p.topics.length);
  const example = sample ? [sample.prop, sample.stats.length ? sample.breakdown : sample.topics.join(' + ')].join(' · ') : '';
  return [example, 'player and team names stay hidden here. VIP gets the full card and the reasoning behind each play.',
    '2 days free · '+terms].filter(Boolean).join('\n\n');
}

module.exports = {withTrial, freeOffer, previewText};
