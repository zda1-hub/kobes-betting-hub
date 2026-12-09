'use strict';
// Render a supplied clip with supplied betting-meme text. This module does not
// choose a video, generate claims, schedule, upload or publish anything.
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {spawn,spawnSync}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const sharp=require('sharp');
const ffmpeg=require('@ffmpeg-installer/ffmpeg').path;
const escapeXml=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function wrapText(text,max=27) {
  if (typeof text!=='string' || !text.trim() || text.length>110 || /[\u0000-\u001f]/.test(text)) throw new Error('Invalid overlay text');
  const words=text.trim().split(/\s+/); if(words.some(w=>w.length>max)) throw new Error('Overlay word too long');
  const lines=[]; for(const word of words){const last=lines.at(-1);if(last && `${last} ${word}`.length<=max)lines[lines.length-1]+=` ${word}`;else lines.push(word);}
  if(lines.length>4) throw new Error('Overlay text too long'); return lines;
}
function overlaySvg(hook,punchline,dimensions={width:16,height:9}) {
  const lines=wrapText(hook), bottom=punchline ? wrapText(punchline,30) : [];
  const clipHeight=Math.min(1180,Math.round(1080*dimensions.height/dimensions.width));
  const mediaTop=Math.round((1920-clipHeight)/2), lineHeight=64, boxHeight=lines.length*lineHeight+36;
  const topY=Math.max(40,mediaTop-boxHeight-28);
  const bottomY=Math.min(1820-(bottom.length-1)*58,mediaTop+clipHeight+88);
  const top=lines.map((line,i)=>`<text x="540" y="${topY+53+i*lineHeight}" text-anchor="middle">${escapeXml(line)}</text>`).join('');
  const tail=bottom.map((line,i)=>`<text x="540" y="${bottomY+i*58}" text-anchor="middle">${escapeXml(line)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920"><g fill="white" stroke="#111" stroke-width="5" paint-order="stroke" font-family="sans-serif" font-size="54" font-weight="700">${top}</g><g fill="white" stroke="#111" stroke-width="5" paint-order="stroke" font-family="sans-serif" font-size="48" font-weight="700">${tail}</g></svg>`;
}
async function renderBettingMeme({inputPath,outputPath,hook='',punchline=''}) {
  if (!path.isAbsolute(inputPath||'') || !path.isAbsolute(outputPath||'') || path.resolve(inputPath)===path.resolve(outputPath)) throw new Error('Distinct absolute paths required');
  const input=await fs.stat(inputPath); if(!input.isFile() || input.size===0) throw new Error('Input video unavailable');
  const probe=spawnSync(ffmpeg,['-hide_banner','-i',inputPath],{encoding:'utf8',maxBuffer:1024*1024});
  const video=probe.stderr?.match(/Video:[^\n]*?\b(\d{2,5})x(\d{2,5})\b/);
  if(!video) throw new Error('Input video dimensions unavailable');
  const duration=probe.stderr?.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if(!duration || (+duration[1]*3600 + +duration[2]*60 + +duration[3])>60) throw new Error('Source video duration unavailable or over 60 seconds');
  const svg=hook ? overlaySvg(hook,punchline,{width:Number(video[1]),height:Number(video[2])}) : null; const dir=await fs.mkdtemp(path.join(os.tmpdir(),'kbh-meme-'));
  const staged=path.join(path.dirname(outputPath),`.kbh-meme-${randomUUID()}.mp4`);
  try {
    const overlay=path.join(dir,'overlay.png'); if(svg) await sharp(Buffer.from(svg)).resize(720,1280).png().toFile(overlay);
    const filter=svg ? '[0:v]scale=720:786:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2:black,setsar=1[base];[base][1:v]overlay=0:0:shortest=1[v]' : '[0:v]scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2:black,setsar=1[v]';
    const args=['-hide_banner','-loglevel','error','-nostdin','-n','-threads','1','-i',inputPath,...(svg?['-loop','1','-i',overlay]:[]),'-filter_complex_threads','1','-filter_complex',filter,'-map','[v]','-map','0:a?','-c:v','libx264','-threads','1','-preset','ultrafast','-crf','24','-maxrate','1800k','-bufsize','3600k','-pix_fmt','yuv420p','-r','24','-c:a','aac','-b:a','128k','-movflags','+faststart','-shortest',staged];
    await new Promise((resolve,reject)=>{const child=spawn(ffmpeg,args,{stdio:'ignore'});let done=false;const finish=error=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve();};const timer=setTimeout(()=>{child.kill('SIGKILL');finish(new Error('Video render timed out'));},120000);child.once('error',()=>finish(new Error('Video renderer unavailable')));child.once('exit',code=>finish(code===0?null:new Error('Video render failed')));});
    await fs.link(staged,outputPath);
    return {outputPath,width:720,height:1280,audio:'preserved if present',status:'rendered'};
  } finally {await fs.rm(staged,{force:true}); await fs.rm(dir,{recursive:true,force:true});}
}
module.exports={wrapText,overlaySvg,renderBettingMeme};
