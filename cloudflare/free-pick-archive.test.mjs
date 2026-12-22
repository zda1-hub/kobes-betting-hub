import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import app,{archiveRows} from './free-pick-archive.mjs';
const template=readFileSync(new URL('../free-pick-archive.html',import.meta.url),'utf8');
const pick={id:'result-x-2134704129133924534-5ad31e18cabf967b67e4',resultId:'2134758415742177695',body:"THAT'S A WINNER\n\nFREE PICK RESULT: WIN\nJa'Marr Chase over 26.5 longest reception | 26.5 | -118\nFinal: Ja'Marr Chase: 47 longest reception",posted:'2026-12-20T17:35:00.243Z',graded:'2026-12-20T21:10:43.123Z'};
const env={ASSETS:{fetch:()=>new Response(template)},PICK_HISTORY:{prepare:()=>({all:()=>({results:[pick]})})}};
const get=(path,e=env)=>app.fetch(new Request('https://kobesbettinghub.com'+path),e);
test('Phoenix pick date, dedupe and final-only admission',()=>{
 assert.equal(archiveRows([pick,pick]).length,1);
 assert.equal(archiveRows([{...pick,posted:'2026-12-20T01:00Z'}])[0].date,'2026-12-19');
 assert.deepEqual(archiveRows([{...pick,body:'PENDING'}, {...pick,id:'result-x-0-5ad31e18cabf967b67e4'}]),[]);
});
test('daily route and sitemap use canonical dates and escape public copy',async()=>{
 const html=await(await get('/free-pick-archive/2026-12-20')).text();
 assert.match(html,/canonical" href="https:\/\/kobesbettinghub.com\/free-pick-archive\/2026-12-20"/);
 assert.match(html,/Ja'Marr Chase: 47 longest reception/);
 assert.doesNotMatch(html,/data-archive-search/);
 assert.match(await(await get('/free-pick-sitemap.xml')).text(),/2026-12-20/);
 assert.equal((await get('/free-pick-archive/2026-12-19')).status,404);
 assert.equal((await get('/free-pick-archive',{})).status,503);
 assert.equal(await(await get('/join')).text(),template);
});
test('only join published original free picks to published finals, including losses',async()=>{
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE approved_posts(id TEXT,x_post_id TEXT,published_at TEXT,body TEXT,status TEXT)');
 const insert=db.prepare('INSERT INTO approved_posts VALUES (?,?,?,?,?)');
 insert.run('free-x-a','2134704129133924534',pick.posted,'free pick','published');
 insert.run(pick.id,pick.resultId,pick.graded,'FREE PICK RESULT: LOSS\n<script>\nFinal: test','approved');
 const settings={...env,PICK_HISTORY:{prepare:sql=>({all:()=>({results:db.prepare(sql).all()})})}};
 assert.equal((await get('/free-pick-archive',settings)).status,503);
 db.exec("UPDATE approved_posts SET status='published'");
 const html=await(await get('/free-pick-archive',settings)).text();
 assert.match(html,/class="grade LOSS"/);
 assert.match(html,/&lt;script&gt;/);
 db.close();
});
