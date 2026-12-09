'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs/promises');const path=require('node:path');const os=require('node:os');const {spawnSync}=require('node:child_process');const ffmpeg=require('@ffmpeg-installer/ffmpeg').path;const sharp=require('sharp');const {extractMemeFrames}=require('./instagram-meme-frames');
test('extracts bounded image frames from a real local video and refuses occupied output',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'kbh-frames-'));const input=path.join(dir,'fixture.mp4'),out=path.join(dir,'frames');
 try {const generated=spawnSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=320x240:d=4','-c:v','libx264','-pix_fmt','yuv420p',input]);assert.equal(generated.status,0);
 const frames=await extractMemeFrames({inputPath:input,outputDirectory:out});assert.ok(frames.length>=1&&frames.length<=6);assert.equal((await sharp(frames[0]).metadata()).format,'jpeg');
 await assert.rejects(extractMemeFrames({inputPath:input,outputDirectory:out}),/must be empty/);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
