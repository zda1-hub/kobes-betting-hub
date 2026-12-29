'use strict';
const path=require('node:path');
const fs=require('node:fs/promises');
const sharp=require('sharp');
const {posterCanvas}=require('./editorial-art');
const {hash}=require('./vip-winners');
async function render(card,directory){
 const {svg,orange,box,label}=posterCanvas(1350);
 const blue='#00beff', white='#fff';
 const logo=await sharp(path.join(__dirname,'../../companion/public/icon192.png')).resize(152,152,{fit:'contain',background:'#00000000'}).png().toBuffer();
 const layers=[{input:logo,left:868,top:30}];
 box(54,52,200,65,orange);label(154,97,['expert','writeup'].includes(card.kind)?'WIN':card.kind==='trend'?'TREND':'STREAK',39,white,180);
 label(549,103,'KOBE’S BETTING HUB',48,white,548);
 svg[svg.length-1]=svg.at(-1).replace('BETTING','<tspan fill="#ff5500">BETTING</tspan>');
 box(54,175,970,3,blue);
 label(540,270,card.title,60);
 const words=(str,center,y,width,maxLines,size,color)=>{
  const lines=[];let line='';
  for(const word of str.split(' ')){
   if(line&&(line+' '+word).length>width/(size*.65)){lines.push(line);line=''}
   line=[line,word].filter(Boolean).join(' ');
  }
  lines.push(line);
  if(lines.length>maxLines){if(size<=32)throw Error('Winner copy too long');return words(str,center,y,width,maxLines,size-3,color)}
  lines.forEach((l,i)=>label(center,y+(i-(lines.length-1)/2)*(size+9),l,size,color,width));
 };
 words(card.source,540,381,928,2,57,orange);
 // The operator supplies licensed, pick-specific files. No guessed player or team.
 let image;
 if(directory){
  for(const suffix of ['player','team']){
   try{image=await fs.readFile(path.join(directory,hash(card.pickId)+'.'+suffix+'.png'));break}
   catch(e){if(e.code!=='ENOENT')throw e}
  }
 }
 const x=image?730:540,w=image?590:970;
 if(image){
  box(54,470,356,620,'#191919',orange);
  const png=await sharp(image,{limitInputPixels:24000000}).resize(344,608,{fit:'contain',background:'#00000000'}).png().toBuffer();
  layers.push({input:png,left:60,top:476});
 }
 box(x-w/2,470,w,620,'#202020','#414141');
 box(x-w/2,470,w,6,orange);
 words(card.selection,x,653,w-56,4,58,white);
 label(x,839,card.sample===1?'FINAL RESULT':'GRADED SAMPLE',33,blue,w-50);
 words(card.result,x,959,w-56,3,49,white);
 box(54,1130,972,120,'#191919',orange);
 const facts=[card.odds?'Odds '+card.odds:'',card.units!=null?'+'+card.units+'u':'',card.sample>1?card.period:card.period.split(' ')[0]];
 label(540,1204,facts.filter(Boolean).join('   •   '),42,white,914);
 label(540,1312,'KOBESBETTINGHUB.COM',30,'#bbb');
 const png=await sharp(Buffer.from(svg.join('')+'</svg>')).composite(layers).png().toBuffer();
 if(png.length>5500000)throw Error('Winner PNG too large');
 return png.toString('base64');
}
module.exports={render};
