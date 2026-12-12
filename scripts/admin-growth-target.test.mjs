import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source=await readFile(new URL('../admin-analytics.js',import.meta.url),'utf8');
const html=await readFile(new URL('../admin-analytics.html',import.meta.url),'utf8');

function target(){
  const elements=new Map();
  const document={
    querySelector(selector){
      if(!elements.has(selector))elements.set(selector,{textContent:'',innerHTML:'',addEventListener(){}});
      return elements.get(selector);
    },
    querySelectorAll(){return [];},
  };
  const context=vm.createContext({
    document,window:{__KBH_MEMBERSHIP_CONFIG__:{}},location:{hash:''},
    localStorage:{getItem:()=>''},sessionStorage:{getItem:()=>''},URL,URLSearchParams,
  });
  vm.runInContext(source,context);
  return (scoreboard,generatedAt)=>{
    context.renderTarget({scoreboard,generatedAt});
    const markup=document.querySelector('[data-target]').innerHTML;
    assert.doesNotMatch(markup,/NaN|Infinity|undefined/);
    const cards=Object.fromEntries([...markup.matchAll(/<span>([^<]+)<\/span><strong[^>]*>([^<]+)<\/strong>/g)]
      .map(([,label,value])=>[label,value]));
    return {
      ...cards,
      note:document.querySelector('[data-target-note]').textContent,
      milestone:document.querySelector('[data-target-milestones]').textContent,
    };
  };
}

test('the Jan 31 target counts paid subscriptions only and includes net losses in the gap to pace',()=>{
  assert.match(html,/id="growth-target"><h2>1,000 active paid subscriptions by January 31, 2027/);
  for(const attr of ['data-target','data-target-note','data-target-milestones'])assert.ok(html.includes(attr+'>'));
  const view=target()({activePaid:10,activeTrials:91,entitled:101,netAddsLast7:-7},'2026-12-12T15:00:00Z');
  assert.equal(view['Active paid now'],'10');
  assert.equal(view['Gap to 1,000'],'990');
  assert.equal(view['Full days left'],'50');
  assert.equal(view['Net needed per day'],'19.80');
  assert.equal(view['Net adds · last 7 days'],'-7');
  assert.equal(view['Net per day · last 7'],'-1.00');
  assert.match(view.note,/20\.80 net adds per day short/);
  assert.match(view.milestone,/25 paid \(15 more\)/);
});

test('Phoenix midnight starts the final day and Feb 1 ends the goal window without assuming a closing count',()=>{
  const render=target();
  const s={activePaid:981,netAddsLast7:21};
  const before=render(s,'2027-01-31T06:59:59.999Z');
  assert.equal(before['Full days left'],'1');
  assert.equal(before['Net needed per day'],'19.00');
  for(const timestamp of ['2027-01-31T07:00:00Z','2027-02-01T06:59:59.999Z']){
    const final=render(s,timestamp);
    assert.equal(final['Full days left'],'0');
    assert.equal(final['Net needed today'],'19');
    assert.match(final.note,/final day/);
  }
  const after=render(s,'2027-02-01T07:00:00Z');
  assert.equal(after['Goal window'],'Ended');
  assert.equal(after['Net needed today'],undefined);
  assert.match(after.note,/deadline has passed/);
  assert.equal(after.milestone,'');
});

test('a goal met, an on-pace week and missing inputs stay distinct during refresh',()=>{
  const render=target();
  const date='2026-12-12T17:00:00Z';
  assert.match(render({activePaid:500,netAddsLast7:70},date).note,/met or exceeded/);
  const over=render({activePaid:1010,netAddsLast7:-7},date);
  assert.equal(over['Gap to 1,000'],'0');
  assert.equal(over['Net needed per day'],'0.00');
  assert.match(over.note,/above the goal/);
  assert.equal(over.milestone,'');
  const missingWeek=render({activePaid:0,netAddsLast7:null},date);
  assert.equal(missingWeek['Net needed per day'],'20.00');
  assert.equal(missingWeek['Net per day · last 7'],'Unavailable');
  assert.match(missingWeek.note,/unavailable/);
  for(const snapshot of [undefined,{activePaid:null},{activePaid:-10}]){
    const missingCount=render(snapshot,date);
    assert.equal(missingCount['Gap to 1,000'],'Unavailable');
    assert.equal(missingCount['Net needed per day'],'Unavailable');
    assert.equal(missingCount.milestone,'');
  }
  const invalid=render({activePaid:10},'invalid');
  assert.equal(invalid['Full days left'],'Unavailable');
  assert.equal(invalid['Net needed per day'],'Unavailable');
});
