import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
test('free results and membership are reachable from organic entry points',()=>{
 for(const name of ['index','join','free-pick','results','guides/index','guides/nba-player-props','guides/nfl-receiving-props','guides/how-to-choose-a-sports-betting-discord']){
   assert.match(source(name+'.html'),/href="\/free-pick-archive"/,name);
 }
 assert.match(source('free-pick-archive.html'),/href="\/join"/);
 assert.match(source('robots.txt'),/Sitemap: https:\/\/kobesbettinghub.com\/free-pick-sitemap.xml/);
});
test('retired alerts are not sold as a benefit',()=>{
 const page=source('guides/sports-betting-arbitrage-explained.html');
 assert.match(page,/no longer offers arbitrage alerts/);
 assert.doesNotMatch(page,/hub-alerts|how hub alerts reach members/i);
});
