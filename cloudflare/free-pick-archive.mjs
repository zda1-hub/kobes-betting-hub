const home='https://kobesbettinghub.com/free-pick-archive';
const query=`SELECT r.id, r.x_post_id AS resultId, r.body, r.published_at AS graded, p.published_at AS posted FROM approved_posts r JOIN approved_posts p ON p.x_post_id=substr(r.id,10,length(r.id)-30) AND p.id LIKE 'free-x-%' AND p.status='published' WHERE r.id LIKE 'result-x-%' AND r.status='published' ORDER BY p.published_at DESC`;
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const dateLabel=day=>new Date(day+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'America/Phoenix',month:'short',day:'numeric',year:'numeric'});
export function archiveRows(results){
  const picks=new Map();
  for(const row of results){
    const parent=/^result-x-([1-9]\d{0,24})-[a-f0-9]{20}$/.exec(row.id)?.[1];
    const grade=/(?:^|\n)FREE PICK RESULT: (WIN|LOSS|PUSH|VOID)\n([^\n]+)\nFinal: ([^\n]+)/.exec(row.body);
    if(!parent||!grade||!/^\d+$/.test(row.resultId)||!(Date.parse(row.posted)<=Date.parse(row.graded)))continue;
    const date=new Date(row.posted).toLocaleDateString('en-CA',{timeZone:'America/Phoenix'});
    const [play,...terms]=grade[2].split(' | ');
    const odds=terms.find(term=>/^[+-]\d{3,5}$/.test(term));
    const wager=[play,...terms.filter(t=>t!==odds&&!play.toLowerCase().includes(t.toLowerCase())),odds].filter(Boolean).join(' · ');
    picks.set(parent,{date,parent,resultId:row.resultId,wager,grade:grade[1],final:grade[3]});
  }
  return [...picks.values()];
}
export function list(rows,detail=false){
  return rows.map(({date,parent,resultId,wager,grade,final})=>`<article>
    <div><span class="grade ${grade}">${grade}</span> ${detail?dateLabel(date):`<a href="/free-pick-archive/${date}">${dateLabel(date)}</a>`}</div>
    <h2>${escape(wager)}</h2><p>Final • ${escape(final)}</p>
    <div><a href="https://x.com/kobesbettinghub/status/${parent}">Original pick</a> · <a href="https://x.com/kobesbettinghub/status/${resultId}">Graded result</a></div>
  </article>`).join('\n');
}
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    const match=/^\/free-pick-archive(?:\/(\d{4}-\d{2}-\d{2}))?$/.exec(url.pathname);
    const sitemap=url.pathname==='/free-pick-sitemap.xml';
    if(!match&&!sitemap)return env.ASSETS.fetch(request);
    if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
    const respond=(content,status=200)=>new Response(request.method==='HEAD'?null:content,{status,headers:{
      'Content-Type':sitemap?'application/xml; charset=utf-8':'text/html; charset=utf-8',
      'Cache-Control':status===200?'public, max-age=300':'no-store',
      ...(url.hostname==='kobesbettinghub.com'?{}:{'X-Robots-Tag':'noindex'})
    }});
    try{
      const rows=archiveRows((await env.PICK_HISTORY.prepare(query).all()).results);
      if(!rows.length)throw Error('Archive unavailable');
      if(sitemap){
        const dates=[...new Set(rows.map(r=>r.date))];
        return respond(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${dates.map(date=>`<url><loc>${home}/${date}</loc></url>`).join('')}</urlset>`);
      }
      const day=match[1];
      const picks=day?rows.filter(r=>r.date===day):rows;
      if(!picks.length)return respond('No published results for this date.',404);
      const template=await env.ASSETS.fetch(new URL('/free-pick-archive',url).href);
      if(!template.ok)throw Error('Missing archive template');
      let page=(await template.text()).replace(/<!--archive-->[\s\S]*?<!--endarchive-->/,()=>list(picks,!!day));
      if(day){
        const label=dateLabel(day);
        page=page.replace(home,home+'/'+day)
          .replace(/<title>.*?<\/title>/,()=>`<title>${escape(picks[0].wager)} | ${label} Free Pick Results</title>`)
          .replace(/<meta name="description"[^>]*>/,()=>`<meta name="description" content="Check the posted pick and final for ${label}. ${escape(picks[0].wager)}. ${escape(picks[0].final)}.">`)
          .replace(/<h1>.*?<\/h1>/,`<h1>Free picks for ${label}</h1>`)
          .replace(/<form[^>]*>[\s\S]*?<\/form>/,'<p><a href="/free-pick-archive">Browse all graded free picks</a></p>');
      }
      return respond(page);
    }catch{
      return respond('Pick archive temporarily unavailable.',503);
    }
  }
};
