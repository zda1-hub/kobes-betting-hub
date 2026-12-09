const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process'); const ffmpeg=require('@ffmpeg-installer/ffmpeg').path;
const {wrapText,overlaySvg,renderBettingMeme}=require('./render-betting-meme');
test('overlay wraps text safely and escapes markup',()=>{
 assert.deepEqual(wrapText('When the last leg hits'),['When the last leg hits']);
 assert.match(overlaySvg('A & B < C','small win'),/A &amp; B &lt; C/);
 assert.throws(()=>wrapText('x'.repeat(50))); assert.throws(()=>wrapText('bad\ntext'));
});
test('renders a vertical clip while preserving its audio',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'kbh-render-test-'));
 try {
  const input=path.join(dir,'input.mp4'),output=path.join(dir,'output.mp4');
  const source=spawnSync(ffmpeg,['-hide_banner','-loglevel','error','-f','lavfi','-i','color=c=blue:s=320x180:r=3:d=1','-f','lavfi','-i','sine=frequency=440:duration=1','-c:v','libx264','-c:a','aac','-shortest',input],{encoding:'utf8'});
  assert.equal(source.status,0,source.stderr);
  const result=await renderBettingMeme({inputPath:input,outputPath:output,hook:'When the last leg hits',punchline:'Profit: twelve bucks'});
  assert.equal(result.status,'rendered'); assert.ok((await fs.stat(output)).size>0);
  const probe=spawnSync(ffmpeg,['-hide_banner','-i',output],{encoding:'utf8'});
  assert.match(probe.stderr,/720x1280/); assert.match(probe.stderr,/Audio:/);
  const clean=path.join(dir,'clean.mp4');await renderBettingMeme({inputPath:input,outputPath:clean});
  const cleanProbe=spawnSync(ffmpeg,['-hide_banner','-i',clean],{encoding:'utf8'});assert.match(cleanProbe.stderr,/720x1280/);assert.match(cleanProbe.stderr,/Audio:/);
 } finally {await fs.rm(dir,{recursive:true,force:true});}
});
