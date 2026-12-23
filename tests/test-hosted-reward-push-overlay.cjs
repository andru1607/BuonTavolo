'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {makeOverlay}=require('./qa-hosted-candidate-overlay.cjs');
const source=fs.readFileSync('official.js','utf8'),html=fs.readFileSync('index.html','utf8'),qrSource=fs.readFileSync('client/candidates/welcome-qr-attribution.js','utf8');
const key='sb_publishable_fixture_only',sha='a'.repeat(40);
const off=makeOverlay(source,html,key,sha),on=makeOverlay(source,html,key,sha,{enableRewards:true,enablePush:true,qrSource});
for(const f of [off,on]){
 assert.ok(f['official.js'].includes("const PROJECT_REF='mjyrzssdsxojbbahaome';"));
 assert.ok(f['config.js'].includes('"registrationEnabled":false')&&f['config.js'].includes('"reputationSharingEnabled":false'));
 assert.ok(f['official.js'].includes('QA_HOST_REQUIRED')&&f['official.js'].includes('gooddiner-qa\\.invalid'));
 assert.ok(f['official.js'].includes('Azione non disponibile in QA.'));
 assert.ok(!f['index.html'].includes('gd-web-analytics.js'));
 assert.ok(f['vercel.json'].includes('noindex, nofollow')&&f['vercel.json'].includes('no-store')&&!f['vercel.json'].includes('ixczkhmvbjszgmlqznlk'));
 new Function(f['official.js']);new Function(f['config.js']);
}
assert.ok(off['official.js'].includes('const welcomeReleaseGate=false;')&&!off['sw.js']);
assert.ok(on['official.js'].includes('const welcomeReleaseGate=true;')&&on['config.js'].includes('"rewardsEnabled":true'));
assert.ok(on['official.js'].includes('Materiale QA: non distribuire o stampare.'));
assert.ok(on['official.js'].includes('window.GoodDinerQAStartup?.allow(true)'));
assert.ok(off['official.js'].includes('window.GoodDinerQAStartup?.allow(false)'));
assert.ok(on['index.html'].indexOf('/qa-startup.js')<on['index.html'].indexOf('/official.js'));
assert.ok(on['official.js'].includes('GD.init().catch('));
assert.ok(on['index.html'].includes('/qa-install.js')&&on['index.html'].includes('/manifest.webmanifest'));
assert.ok(!on['sw.js'].includes('caches')&&!on['sw.js'].includes("addEventListener('fetch'"));
assert.equal(JSON.parse(on['manifest.webmanifest']).name,'GoodDiner QA');
const origin='https://gooddiner-qa-fixture-alexs-projects-6caacd12.vercel.app',location=new URL(origin),m={exports:{}};
new Function('location','module',on['client/candidates/welcome-qr-attribution.js'])(location,m);
const id='30000000-0000-4000-8000-000000000001',token='a'.repeat(64),link=m.exports.makeLink(id,token);
assert.equal(new URL(link).origin,origin);assert.ok(m.exports.parse(link));
assert.equal(m.exports.parse(link.replace(origin,'https://www.gooddiner.it')),null);
assert.throws(()=>new Function('location','module',on['client/candidates/welcome-qr-attribution.js'])(new URL('https://www.gooddiner.it'),{exports:{}}),/QA_HOST_REQUIRED/);
new Function(on['sw.js']);new Function(on['qa-install.js']);
function startup(query,hash='',push=true){
 const window={addEventListener(){}},location={hostname:'gooddiner-qa-fixture-alexs-projects-6caacd12.vercel.app',pathname:'/',search:query,hash},urls=[];
 new Function('window','location','history','setTimeout',on['qa-startup.js'])(window,location,{replaceState(a,b,url){urls.push(url)}},()=>{});
 return {allowed:window.GoodDinerQAStartup.allow(push),urls};
}
assert.deepEqual(startup('?_vercel_share=fixture-token_123'),{allowed:true,urls:['/']});
assert.deepEqual(startup('?_vercel_share=fixture&gd_notifications=1'),{allowed:true,urls:['/?gd_notifications=1']});
assert.equal(startup('?gd_notifications=1','',false).allowed,false);
assert.equal(startup('?_vercel_share=one&_vercel_share=two').allowed,false);
assert.equal(startup('?_vercel_share=fixture&gd_preview=customer').allowed,false);
assert.equal(startup('?_vercel_share=fixture','#access_token=fixture').allowed,false);
assert.equal(startup('').allowed,true);
assert.equal(startup('?gd_notifications=1').allowed,true);
assert.equal(startup('?gd_notifications=2').allowed,false);
assert.throws(()=>makeOverlay(source,html,key,sha,{enableRewards:true}),/Unexpected overlay anchor/);
console.log('QA_REWARDS_PUSH_OVERLAY_PASS: default off; explicit QA only; no public QR, no registration or printing, no service-worker cache');
