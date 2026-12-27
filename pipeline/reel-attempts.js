'use strict';

// The daily budget counts paid reviews, including rejects. Reuse that same
// persistent audit trail across slots, restarts and overlapping candidate pages.
async function reviewedSources(query) {
  const result=await query(`
    SELECT DISTINCT s.external_post_id AS source_id
    FROM extraction_runs r JOIN source_posts s ON s.id=r.source_post_id
    WHERE s.platform='Instagram' AND r.prompt_version='instagram-meme-caption-v3'
      AND r.started_at >= NOW() - interval '14 days'
      AND (r.started_at >= date_trunc('day',NOW() AT TIME ZONE 'America/Phoenix') AT TIME ZONE 'America/Phoenix'
        OR r.error_code IN ('DRAFT_UNUSABLE','FOOTAGE_REJECTED','CROP_UNSAFE'))`);
  if(!result?.rows) throw Error('Reel review history unavailable');
  return new Set(result.rows.map(r=>String(r.source_id)));
}
module.exports={reviewedSources};
