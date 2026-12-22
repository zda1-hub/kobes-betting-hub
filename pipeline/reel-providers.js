'use strict';
const sleep = require('node:timers/promises').setTimeout;
const tt = 'https://open.tiktokapis.com/v2/';
const bearer = token => ({Authorization:'Bearer '+token});
const json = body => ({method:'POST',body:JSON.stringify(body),headers:{'Content-Type':'application/json'}});
async function request(url,options={}) {
  const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(90000),...options});
  if(!r.ok)throw Error('provider rejected');
  return r;
}
async function read(url,options){return (await request(url,options)).json();}
function need(ok,reason){if(!ok)throw Object.assign(Error(reason),{reason});}
function worker(e){
  need(e.INSTAGRAM_MEME_WORKER_ORIGIN && e.INSTAGRAM_MEME_PUBLISH_SECRET && e.INSTAGRAM_MEME_PUBLISH_ENABLED==='true','missing worker config');
  const origin=new URL(e.INSTAGRAM_MEME_WORKER_ORIGIN);
  need(origin.protocol==='https:','invalid origin');
  return origin.origin+'/internal/instagram/';
}
async function instagram(e){
  const url=worker(e);
  const headers=bearer(e.INSTAGRAM_MEME_PUBLISH_SECRET);
  const health=await read(new URL('/health',url));
  need(health.configured && health.reelsEnabled,'worker disabled');
  const check=await read(url+'reel-auth',{headers}).catch(()=>null);
  need(check?.verified && check.target==='thbettinghub','worker enabled, publish permission unverified');
  return async ({channel,video,meta})=>{
    const msg=await channel.send({content:'Sending Reel to @thbettinghub',allowedMentions:{parse:[]},
      files:[{attachment:video,name:'instagram-meme.mp4'}]});
    const videoUrl=msg.attachments.first()?.url;
    need(videoUrl,'missing attachment');
    const {sourceId,digest,caption}=meta;
    const body=json({sourceId,digest,caption,videoUrl,channelId:channel.id});
    for(let i=0;i<20;i++){
      const result=await read(url+'approved-meme',{...body,headers:{...body.headers,...headers}});
      if(result.status==='published' && /^\d+$/.test(result.mediaId)){
        const postId=String(result.mediaId);
        const info=await read(url+'reel-auth?media='+postId,{headers}).catch(()=>null);
        const publicUrl=info?.permalink||null;
        await msg.edit({content:'✅ @thbettinghub posted • '+(publicUrl||postId),allowedMentions:{parse:[]}}).catch(()=>{});
        return {status:'published',postId,publicUrl};
      }
      if(result.status!=='processing')break;
      await sleep(15000);
    }
    await msg.edit({content:'Instagram publication unconfirmed'}).catch(()=>{});
    return {status:'unconfirmed'};
  };
}
async function youtube(e){
  need(e.YOUTUBE_CLIENT_ID && e.YOUTUBE_CLIENT_SECRET && e.YOUTUBE_REFRESH_TOKEN && e.YOUTUBE_CHANNEL_ID,'missing YouTube OAuth or channel');
  const auth=await read('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({
    grant_type:'refresh_token',client_id:e.YOUTUBE_CLIENT_ID,client_secret:e.YOUTUBE_CLIENT_SECRET,refresh_token:e.YOUTUBE_REFRESH_TOKEN})});
  const scopes=(auth.scope||'').split(' ');
  need(auth.access_token && scopes.some(s=>/^https:\/\/www.googleapis.com\/auth\/youtube(?:\.upload|\.force-ssl)?$/.test(s)),'missing upload scope');
  const headers=bearer(auth.access_token);
  const channels=await read('https://www.googleapis.com/youtube/v3/channels?part=id&mine=true',{headers});
  need(channels.items?.length===1 && channels.items[0].id===e.YOUTUBE_CHANNEL_ID,'wrong channel');
  return async ({video,meta})=>{
    const body=json({snippet:{title:meta.caption.split('\n')[0].slice(0,100),description:meta.caption},status:{privacyStatus:'public',selfDeclaredMadeForKids:false}});
    const init=await request('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {...body,headers:{...headers,...body.headers,'X-Upload-Content-Type':'video/mp4','X-Upload-Content-Length':String(video.length)}});
    const upload=new URL(init.headers.get('location'));
    need(upload.origin==='https://www.googleapis.com','invalid upload location');
    const result=await read(upload,{method:'PUT',headers:{...headers,'Content-Type':'video/mp4'},body:video});
    need(/^[\w-]{11}$/.test(result.id||''),'missing video id');
    for(let i=0;i<12;i++){
      const info=await read('https://www.googleapis.com/youtube/v3/videos?part=status&id='+result.id,{headers}).catch(()=>null);
      const status=info?.items?.[0]?.status;
      if(status?.privacyStatus==='public' && status.uploadStatus==='processed')
        return {status:'published',postId:result.id,publicUrl:'https://youtube.com/shorts/'+result.id};
      if(['failed','rejected','deleted'].includes(status?.uploadStatus))break;
      await sleep(5000);
    }
    return {status:'unconfirmed',postId:result.id};
  };
}
async function tiktok(e){
  need(e.TIKTOK_ACCESS_TOKEN && e.TIKTOK_USERNAME,'missing TikTok authorization');
  async function call(endpoint,payload){
    const body=json(payload);
    const res=await request(tt+'post/publish/'+endpoint+'/',{...body,headers:{...body.headers,...bearer(e.TIKTOK_ACCESS_TOKEN)}});
    const result=JSON.parse(await res.text(),(k,v,ctx)=>typeof v==='number'&&!Number.isSafeInteger(v)?ctx.source:v);
    need(result.error?.code==='ok','TikTok permission denied');
    return result.data;
  }
  const creator=await call('creator_info/query',{});
  need(creator.creator_username===e.TIKTOK_USERNAME && creator.privacy_level_options.includes('PUBLIC_TO_EVERYONE'),'wrong creator or public posting denied');
  // An audited client must collect consent for this exact video and caption.
  return async ({video,meta})=>{
    const size=video.length;
    need(size<=64000000 && creator.max_video_post_duration_sec>=15,'unsupported clip');
    const {publish_id,upload_url}=await call('video/init',{post_info:{title:meta.caption,privacy_level:'PUBLIC_TO_EVERYONE',
      disable_comment:true,disable_duet:true,disable_stitch:true,brand_organic_toggle:true},
      source_info:{source:'FILE_UPLOAD',video_size:size,chunk_size:size,total_chunk_count:1}});
    need(new URL(upload_url).protocol==='https:' && publish_id,'upload unavailable');
    await request(upload_url,{method:'PUT',headers:{'Content-Type':'video/mp4','Content-Range':'bytes 0-'+(size-1)+'/'+size},body:video});
    for(let i=0;i<12;i++){
      await sleep(5000);
      const status=await call('status/fetch',{publish_id});
      const id=status.publicaly_available_post_id?.[0]??status.publicly_available_post_id?.[0];
      if(status.status==='PUBLISH_COMPLETE' && /^\d+$/.test(id))
        return {status:'published',postId:String(id),publicUrl:'https://www.tiktok.com/@'+e.TIKTOK_USERNAME+'/video/'+id};
      if(status.status==='FAILED')break;
    }
    return {status:'unconfirmed',operationId:publish_id};
  };
}
module.exports={instagram,youtube,tiktok};
