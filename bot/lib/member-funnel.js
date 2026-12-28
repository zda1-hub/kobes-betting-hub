const { OPENER }=require('./sweat-poll');
const invite=require('../../config/discord-invite.json').url;
const site='https://kobesbettinghub.com/';
const welcome=[
  'welcome to kobe’s betting hub. start here.',
  'free picks and breakdowns → <#1539061878062583848>',
  'one free trend a day → <#1571285899717771365>',
  'check the expert sheet → <#1555358321744019506>',
  'vip gets trend searches, leaked experts and full writeups. try it free for 2 days → '+site,
  'drop the game you want me to look at in <#1276995106779693088>'
].join('\n');
const comments=['sent it. check your dms','got you. it’s in your inbox','just sent the discord link'];
const dm='here’s the discord → '+invite+'\nstart in free picks. you get the breakdown and one blind trend a day.\nwant the full board? try vip free for 2 days → '+site;
const existing='got a friend who wants the board? send them your referral link.\nyou get $20 after their first eligible $32.99 month clears the 7 day hold. trials alone don’t count.\nus only, 21+. get your link and check eligibility → '+site+'refer.html';
const proposal='bring 3 new friends into the hub and get a week of vip with full trend search.\neach friend has to stick around for 7 days and join the chat on 2 separate days.';
function funnelDrafts(date){
 const draft=(destination,review_copy)=>({status:'PENDING_APPROVAL',destination,review_copy});
 return {
  'welcomePin-v1':draft('#start-here (proposed)',welcome),
  'sweatOpener-v1':draft('#game-day-sweat (proposed)',OPENER),
  'manychat-v1':{...draft('Instagram • BOARD or TRENDS',comments.join('\n')+'\n\n'+dm),keywords:['BOARD','TRENDS'],comments,dm},
  'referralProposal-v1':{...draft('Internal offer review only','PROPOSAL ONLY • no reward enabled\n'+proposal),
    proposed_rules:'One week per inviter. New accounts only. One inviter per friend. Exclude bots, self invites and duplicate accounts. Decide on stacking and current VIPs before launch. No billing or entitlement changes.'},
  ['referralAnnouncement-'+date]:draft('Daily announcement option • existing program only',existing)
 };
}
module.exports={funnelDrafts};
