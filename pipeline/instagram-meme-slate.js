'use strict';

// Planning only. An item is not publishable until an actual edited video,
// context-specific betting overlay and a caption exist and Meta accepts it.
const DEFAULT_SLOTS = Object.freeze(['09:00','12:00','16:00','19:00']);
function utcForPhoenix(day, localTime) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d\d:\d\d$/.test(localTime)) throw new Error('Invalid date or time');
  const [y,m,d] = day.split('-').map(Number), [hour,minute] = localTime.split(':').map(Number);
  const date = new Date(Date.UTC(y,m-1,d,hour+7,minute));
  const check = new Date(Date.UTC(y,m-1,d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m-1 || check.getUTCDate() !== d || hour > 23 || minute > 59) throw new Error('Invalid date or time');
  return date.toISOString();
}
function planMemeSlate({candidates, day, alreadyPublishedIds=[], occupiedSlots=[], existingDailyCount=0}) {
  if (!Array.isArray(candidates) || !Array.isArray(alreadyPublishedIds) || !Array.isArray(occupiedSlots) ||
      !Number.isInteger(existingDailyCount) || existingDailyCount < 0) throw new Error('Invalid slate input');
  utcForPhoenix(day, DEFAULT_SLOTS[0]);
  const slots = DEFAULT_SLOTS.filter(slot=>!occupiedSlots.includes(slot));
  const capacity = Math.max(0,Math.min(slots.length,4-existingDailyCount));
  const used = new Set(alreadyPublishedIds.map(String)), selected=[];
  const ranked = [...candidates].filter(row=>row && row.mediaAvailable === true && Number.isFinite(row.interactionsPerFollower) &&
    Number.isFinite(row.viewsPerFollower) && Number.isSafeInteger(row.views) && row.views >= 150000 && row.likes >= 10000 && row.comments >= 1000 && /^\d{5,32}$/.test(String(row.sourceId || ''))).sort((a,b)=>b.interactionsPerFollower-a.interactionsPerFollower || b.viewsPerFollower-a.viewsPerFollower || b.views-a.views);
  for (const row of ranked) {
    if (selected.length >= capacity) break;
    const id=String(row.sourceId); if (used.has(id)) continue;
    used.add(id);
    selected.push({sourceId:id,sourceAccount:row.sourceAccount,permalink:row.permalink,
      interactionsPerFollower:row.interactionsPerFollower,views:row.views,
      scheduledAt:utcForPhoenix(day,slots[selected.length]), localTime:slots[selected.length], state:'needs_edit'});
  }
  return {day,timezone:'America/Phoenix',dailyCap:4,existingDailyCount,selected,
    missingForThree:Math.max(0,3-selected.length),
    note:'Planning only. No video has been edited, uploaded, or published.'};
}
module.exports={DEFAULT_SLOTS,utcForPhoenix,planMemeSlate};
