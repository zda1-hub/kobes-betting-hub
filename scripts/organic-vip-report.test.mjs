import test from 'node:test';
import assert from 'node:assert/strict';
import report from './organic-vip-report.cjs';

const landing={source:'google',medium:'google',host:'www.google.com',path:'/free-pick',last_session:new Date(),until:new Date()};
test('requires referrer evidence, omits ad or campaign signals and mismatched sources',()=>{
  assert.equal(report.engine(landing),'google');
  for(const change of [{tagged:true},{medium:'ppc'},{host:'google.com.evil.test'},{host:''},{source:'discord'}])
    assert.equal(report.engine({...landing,...change}),undefined);
});
test('keeps joins, checkouts, payments, activation and active status distinct without identifiers',()=>{
  const summary=report.summarize([{...landing,joined:true,checkout:true,checkout_created:true},{...landing,paid:2,activated:1,active:0,email:'private'}, {...landing,path:'/private/secret?id=private'}]);
  assert.deepEqual(summary.landingPages[0],{source:'google',path:'/free-pick',sessions:2,joinSessions:1,checkoutSessions:1,paidSubscriptions:2,paidWithActivation:1,activePaidVip:0});
  assert.doesNotMatch(JSON.stringify(summary),/private|secret/);
});
test('stale data and missing search evidence never imply zero paid conversions',()=>{
  for(const row of [{path:null,last_session:null},{...landing,tagged:true}])
    assert.match(report.summarize([row]).coverage,/paid conversions unknown/);
});
