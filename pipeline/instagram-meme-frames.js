'use strict';

// Extract representative frames for a later context-aware review. This module
// does not infer a joke, call a model, upload media, or publish.
const fs=require('node:fs/promises');
const path=require('node:path');
const {spawn}=require('node:child_process');
const ffmpeg=require('@ffmpeg-installer/ffmpeg').path;
async function extractMemeFrames({inputPath, outputDirectory, timeoutMs=90000}) {
  if (!path.isAbsolute(inputPath||'') || !path.isAbsolute(outputDirectory||'') || !Number.isInteger(timeoutMs) || timeoutMs<1000 || timeoutMs>180000) throw new Error('Invalid frame extraction input');
  const input=await fs.stat(inputPath); if(!input.isFile()||!input.size||input.size>100*1024*1024) throw new Error('Source video unavailable');
  await fs.mkdir(outputDirectory,{recursive:true,mode:0o700});
  const existing=await fs.readdir(outputDirectory); if(existing.length) throw new Error('Frame output directory must be empty');
  const pattern=path.join(outputDirectory,'frame-%02d.jpg');
  const args=['-hide_banner','-loglevel','error','-nostdin','-i',inputPath,'-vf','fps=1/3:start_time=0,scale=640:640:force_original_aspect_ratio=decrease','-frames:v','6','-q:v','4','-n',pattern];
  try {
    await new Promise((resolve,reject)=>{
      const child=spawn(ffmpeg,args,{stdio:'ignore'}); let done=false;
      const finish=error=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve();};
      const timer=setTimeout(()=>{child.kill('SIGKILL');finish(new Error('Frame extraction timed out'));},timeoutMs);
      child.once('error',()=>finish(new Error('Frame extractor unavailable')));
      child.once('exit',code=>finish(code===0?null:new Error('Frame extraction failed')));
    });
    const names=(await fs.readdir(outputDirectory)).filter(x=>/^frame-\d{2}\.jpg$/.test(x)).sort();
    if(!names.length) throw new Error('No frames available for review');
    return names.map(name=>path.join(outputDirectory,name));
  } catch(error) { for(const name of await fs.readdir(outputDirectory).catch(()=>[])) if(/^frame-\d{2}\.jpg$/.test(name)) await fs.rm(path.join(outputDirectory,name),{force:true}); throw error; }
}
module.exports={extractMemeFrames};
