// Compare the two fixed public-page observations already recorded by Radar.
// Never infer advertising performance, revenue, or partnership interest.
const TERMS = ['Discord', 'VIP', 'monthly', 'community'];
const PREFIXES = ['CouchLock Sports (https://couchlocksports.com/): page text in first 256 KB mentions ',
  'ToTheMoon Picks (https://tothemoonpicks.com/): page text in first 256 KB mentions '];

export async function reviewIndustry(db, now, parentId = null) {
  const row = parentId
    ? await db.prepare(`SELECT status,summary,finished_at AS finishedAt FROM war_room_delegations
        WHERE parent_id=? AND workflow='competitor_review'`).bind(parentId).first()
    : await db.prepare(`SELECT status,summary,finishedAt FROM (
        SELECT status,summary,finished_at AS finishedAt FROM war_room_delegations WHERE workflow='competitor_review'
        UNION ALL SELECT status,summary,finished_at AS finishedAt FROM war_room_requests WHERE workflow='competitor_review'
      ) ORDER BY finishedAt DESC LIMIT 1`).first();
  const age = now.getTime() - Date.parse(row?.finishedAt || '');
  if (!row || row.status !== 'completed' || (!parentId && (!Number.isFinite(age) || age < -60000 || age > 86400000))) {
    return {status:'blocked',summary:'Owner attention: a completed public peer-page review from the last 24 hours is required.'};
  }
  const sections = String(row.summary || '').split('; ');
  const observed = PREFIXES.map(prefix => sections.find(part => part.startsWith(prefix))?.slice(prefix.length).split(', ') || []);
  const hasKnownPage = ['CouchLock Sports (https://couchlocksports.com/): ', 'ToTheMoon Picks (https://tothemoonpicks.com/): ']
    .every(prefix => sections.some(part => part.startsWith(prefix)));
  if (!hasKnownPage) return {status:'blocked',summary:'Owner attention: peer-page observations are incomplete.'};
  const common = TERMS.filter(term => observed.every(terms => terms.includes(term)));
  return {status:'completed',summary:`Public peer positioning sample: ${common.length ? 'both pages mention ' + common.join(', ') : 'no shared tracked terms were found'}. Based on the latest two-page sample, not audience demand, ad performance, or partnership interest.`};
}
