'use strict';

// Prepare one real Meta candidate for an exact private Discord review.
// An approval remains a receipt only; this module never publishes to Instagram.
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {findSourceVideo,downloadSourceVideo}=require('./instagram-source-media');
const {renderBettingMeme}=require('./render-betting-meme');
const {extractMemeFrames}=require('./instagram-meme-frames');
const {createMemeCopy}=require('./instagram-meme-writer');
const {sendMemeReview,qualifiedSource}=require('./instagram-meme-reviews');
async function prepareMeme({candidate,scheduledAt,env=process.env,query,channel,submittedBy,canSpend,steps={}}){
 if(!candidate || !/^\d{5,32}$/.test(candidate.sourceId||'') || !Number.isFinite(Date.parse(scheduledAt)) || typeof query!=='function' || typeof canSpend!=='function') throw new Error('Meme preparation setup incomplete');
 const check=steps.qualifiedSource||qualifiedSource;
 if(!await check(query,candidate.sourceId,candidate.permalink)) return {status:'held',reason:'source_not_verified'};
 if(!env.OPENAI_API_KEY) return {status:'held',reason:'caption_model_unavailable'};
 const lookup=steps.findSourceVideo||findSourceVideo;
 const source=await lookup({username:candidate.sourceAccount,sourceId:candidate.sourceId,accountId:env.INSTAGRAM_DISCOVERY_ACCOUNT_ID,token:env.INSTAGRAM_DISCOVERY_TOKEN});
 if(source.status!=='available') return {status:'held',reason:source.reason||'source_unavailable'};
 const tmp=await fs.mkdtemp(path.join(os.tmpdir(),'kbh-meme-review-'));
 try {
  const original=path.join(tmp,'source.mp4'),edited=path.join(tmp,'draft.mp4');
  await (steps.downloadSourceVideo||downloadSourceVideo)({url:source.url,destination:original});
  const framePaths=await (steps.extractMemeFrames||extractMemeFrames)({inputPath:original,outputDirectory:path.join(tmp,'frames')});
  const copy=await (steps.createMemeCopy||createMemeCopy)({source:{...candidate},framePaths,env,canSpend});
  if(copy.status!=='draft') return {status:'held',reason:copy.reason||'caption_unavailable'};
  await (steps.renderBettingMeme||renderBettingMeme)({inputPath:original,outputPath:edited});
  const stat=await fs.stat(edited);if(!stat.isFile()||stat.size<1||stat.size>20*1024*1024) return {status:'held',reason:'edited_video_size'};
  const video=await fs.readFile(edited);
  return await (steps.sendMemeReview||sendMemeReview)({draft:{sourceId:candidate.sourceId,permalink:candidate.permalink,caption:copy.caption,scheduledAt,video},channel,query,submittedBy});
 } catch {return {status:'held',reason:'preparation_failed'};} finally {await fs.rm(tmp,{recursive:true,force:true});}
}
module.exports={prepareMeme};
