'use strict';
const path = require('node:path');
const { promisify } = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const sharp = require('sharp');
const ff = args => exec('ffmpeg', ['-nostdin','-loglevel','error','-threads','1','-filter_threads','1',...args], {timeout:150000});
async function probe(file) {
  const {stdout} = await exec('ffprobe',['-v','error','-show_streams','-show_format','-of','json',file]);
  const {streams,format} = JSON.parse(stdout);
  const video = streams.find(s=>s.codec_type==='video');
  const audio = streams.find(s=>s.codec_type==='audio');
  return {duration:Number(format.duration),video,audio};
}

async function inspect(input, dir, localAudio) {
  const {duration,video,audio} = await probe(input);
  if (!video || !(duration>=6 && duration<=15 && Number(video.duration)>=6)) return null;
  const {stderr} = audio ? await exec('ffmpeg',['-nostdin','-threads','1','-filter_threads','1','-i',input,'-vn','-af','volumedetect','-f','null','-']) : {stderr:''};
  let fallback;
  if (!(Number(stderr.match(/max_volume: ([-.0-9]+)/)?.[1]) > -75)) {
    if (!localAudio || !path.isAbsolute(localAudio) || !(await probe(localAudio)).audio) return null;
    fallback=localAudio;
  }
  // Six contact sheets sample the whole reaction including both edges.
  await ff(['-i',input,'-vf','fps='+24/duration+',scale=300:380:force_original_aspect_ratio=decrease,pad=300:380:(ow-iw)/2:(oh-ih)/2,tile=2x2',
    '-frames:v','6','-q:v','3',path.join(dir,'sheet%d.jpg')]);
  return {fallback,framePaths:Array.from({length:6},(_,i)=>path.join(dir,'sheet'+(i+1)+'.jpg'))};
}

async function render(input,dir,copy,fallback) {
  const {duration}=await probe(input);
  const output = path.join(dir,'reel.mp4');
  const bar = path.join(path.dirname(dir),'bar.png');
  const text = copy.lines.map((line,i)=>'<text x="540" y="'+
    (copy.lines.length===2 ? 235+82*i : 180+80*i)+'">'+line+'</text>').join('');
  for (let size=72;size>=44;size-=2) {
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="420"><g font-family="DejaVu Sans, sans-serif" font-weight="bold" font-size="'+size+'" text-anchor="middle">'+text+'</g></svg>';
    const ink = await sharp(Buffer.from(svg)).trim().toBuffer({resolveWithObject:true});
    if (ink.info.width<=910 && ink.info.width>0) {
      await sharp(Buffer.from(svg)).flatten({background:'white'}).png().toFile(bar);
      break;
    }
  }
  const mark = path.join(path.dirname(dir),'mark.png');
  const label = '@thbettinghub';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="68">
    <g font-family="DejaVu Sans,sans-serif" font-size="32" text-anchor="middle">
      <text x="221" y="46" fill="black" stroke="black" stroke-width="4" opacity=".58">${label}</text>
      <text x="220" y="44" fill="white" opacity=".87">${label}</text>
    </g></svg>`;
  await sharp(Buffer.from(svg)).png().toFile(mark);
  const {top,bottom,left,right}=copy;
  const crop='crop=iw*'+(100-left-right)+'/100:ih*'+(100-top-bottom)+'/100:iw*'+left+'/100:ih*'+top+'/100';
  const graph='[0:v]'+crop+',fps=30,scale=1080:1500:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1[clip];[clip][2:v]overlay=(W-w)/2:H-h-64[marked];[marked]pad=1080:1920:(ow-iw)/2:420+(1500-ih)/2:white[v];[v][1:v]overlay=0:0:format=auto,format=yuv420p[out]';
  await ff(['-i',input,'-i',bar,'-i',mark,...(fallback?['-stream_loop','-1','-i',fallback]:[]),'-filter_complex_threads','1','-filter_complex',graph,
    '-map','[out]','-map',fallback?'3:a:0':'0:a:0','-af','loudnorm=I=-16:TP=-1.5:LRA=11,apad',
    '-t',String(Math.floor(duration*30)/30),'-c:v','libx264','-threads','1','-crf','18','-preset','veryfast','-tune','zerolatency','-maxrate','4M','-bufsize','4M',
    '-c:a','aac','-ar','48000','-b:a','160k','-movflags','+faststart','-map_metadata','-1',output]);
  const result=await probe(output);
  const {video:v,audio:a,duration:d}=result;
  if ((await require('node:fs/promises').stat(output)).size > 9500000) throw Error('Reel exceeds attachment budget');
  if (!(v.width===1080 && v.height===1920 && v.codec_name==='h264' && v.avg_frame_rate==='30/1' &&
      a?.codec_name==='aac' && d>=6 && d<=15 && Number(v.duration)>=6 && Number(a.duration)>=d-.1)) throw Error('invalid output');
  for (const [label,time] of [['start',0],['middle',d/2],['end',Number(v.duration)-.05]]) {
    await ff(['-ss',String(time),'-i',output,'-frames:v','1','-q:v','2',path.join(dir,label+'.jpg')]);
  }
  return {duration:d,width:v.width,height:v.height,fps:v.avg_frame_rate,video:v.codec_name,audio:a.codec_name};
}
module.exports={inspect,render};
