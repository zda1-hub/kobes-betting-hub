const test=require('node:test'),assert=require('node:assert/strict');
const {normalize,report,board,drafts}=require('./editorial');
const {createEditorial,validate}=require('./editorial-review');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const cfg={guild:'10',experts:['20'],writeups:['30']};
const row=(i,result='W',channel='20')=>({pick_id:'pick'+i,post_reference:'https://discord.com/channels/10/'+channel+'/'+i,published_at:'2026-12-28T06:00Z',operating_date:'2026-12-27',status:'GRADED',source_name:'A',selection:'play '+i,wager_scope:'individual',result,result_verified_at:'2026-12-28T06:45Z',result_verified_source:'https://www.espn.com/',league:'NBA',score_or_outcome:'Example: 7 rebounds'});
const end='2026-12-27';
test('Phoenix boundaries, duplicates, conflict, unresolved and exclusions',()=>{
 const r=report(normalize([row(1),row(1),row(2,'L'),row(3,'V'),row(4,'P'),row(5),row(5,'L'),row(6,'W','33'),{...row(7),published_at:'2026-12-28T07:00Z'}],cfg),end);
 assert.equal(r.open,1);assert.equal(r.story.whole_channel.record,'1–1');assert.equal(r.story.whole_channel.pct,'50.0%');assert.equal(r.yesterday.length,5);
});
test('locked baseline plus subsequent decisions, no double counting',()=>{
 const rows=normalize([row(1),{...row(2,'L'),published_at:'2026-12-29T06:00Z'}],cfg);
 const r=report(rows,'2026-12-28',{'All Time|a':{through:end,w:35,l:14}});
 assert.equal(r.story.whole_channel.record,'35–15');
});
test('board never copies a selection into teasers or manufactures a third trend',()=>{
 const rows=normalize([row(1)],cfg),r=report(rows,end);
 const claims=['Example over 6/L7 at Phoenix 8pm','hit in 8 of the last 9 games'];
 assert.equal(board(rows,r,end,claims),undefined);
 const b=board(rows,r,end,[...claims,'Smith hit 7 of 8 at home']);
 assert.doesNotMatch(b.x_self_reply_teasers,/Smith|Example|Phoenix|8pm/);
 assert.throws(()=>validate(b));
});
test('writeups keep losses and hold unresolved media',()=>{
 const r=report(normalize([row(1,'L','30'),row(2,'W','30')],cfg),end);
 const d=drafts(r,end);
 assert.equal(d.writeupGraphic.plays.length,2);assert.throws(()=>validate(d.writeupX));
});
test('private drafts survive restart and unauthorized replies cannot approve',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'editorial-'));
 const sent=[];
 const c={id:'123',name:'social-approvals',isTextBased:()=>true,guildId:'10',guild:{roles:{everyone:{},cache:new Map([['vip',{}]])}},permissionsFor:()=>({has:()=>false}),send:async x=>{sent.push(x);return{id:String(sent.length)}}};
 const setup={...cfg,root,queue:root,review:'123',vip:'vip',client:{channels:{fetch:async()=>c}},authorized:()=>false,paused:async()=>false,readRows:async()=>[row(1),row(2)]};
 const now=new Date('2026-12-28T15:00Z');
 await createEditorial(setup).tick(now);const count=sent.length;assert.ok(count>=3);
 await createEditorial(setup).tick(now);assert.equal(sent.length,count);
 await createEditorial(setup).reply({author:{id:'no'},channelId:'123',channel:c,reference:{messageId:'1'},content:'APPROVED'});
 assert.equal(JSON.parse(await fs.readFile(path.join(root,'daily-editorial','expertStory-'+end+'.json'))).status,'PENDING_APPROVAL');
});
test('private reply selects a contextual option and never contacts a commenter',()=>{
 const suggest=require('./editorial-comments');
 assert.deepEqual(suggest('REPLY IG missed foul'),['Somebody explain how this isn’t a foul.']);
 assert.deepEqual(suggest('REPLY X unrelated'),[]);
});
test('Free Play HTML requires all six facts and escapes copy',async()=>{
 const {freeHtml}=require('./editorial-art');
 const fields={PLAYER_NAME:'A & B',TEAM_NAME:'Example',PROP_LINE:'over 3.5',PROP_STAT:'points',ODDS:'(-115)',PLAYER_CUTOUT_PNG_URL:'https://example.org/player.png'};
 await assert.rejects(freeHtml(fields));
 for(let i=1;i<=6;i++)fields['BULLET_'+i]='fact '+i;
 const html=await freeHtml(fields);
 assert.match(html,/A &amp; B/);assert.match(html,/\(-115\)/);assert.doesNotMatch(html,/{{/);
});
test('board fallback uses completed runs of active sources only',()=>{
 const rows=normalize([row(1)],cfg),r=report(rows,end);
 const claims=['hit in 8 of 10 games','cleared 9 of 11 games'];
 r.samples=[{source:'Other',record:'10–1',label:'Last 7 Days'}];
 assert.equal(board(rows,r,end,claims),undefined);
 r.samples[0].source='A';
 assert.match(board(rows,r,end,claims).x_self_reply_teasers,/10–1 in the last 7 days/);
});
