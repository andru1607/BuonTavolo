'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const app=read('official.js'),cfg=read('config.js'),sql=read('database/candidates/gooddiner_no_show_factual_2026_12_15.sql');
assert.match(cfg,/mfaSetupEnabled:\s*false/);
assert.match(cfg,/factualNoShowEnabled:\s*false/);
assert.match(sql,/SCHEMA_DRIFT_booking_action/);
assert.match(sql,/no_show_feedback_at=no_show_feedback_at/);
assert.doesNotMatch(sql,/then clock_timestamp\(\)\+interval '24 hours' else no_show_feedback_at/);
assert.doesNotMatch(sql,/no-show-v1/);
assert.match(sql,/no_show_without_notice=case when next_status='no_show'/);
assert.match(app,/no_show_consent_version:!factualNoShowEnabled&&form.elements.noShowConsent/);
assert.match(app,/Valutazione storica/);
assert.match(app,/pagehide',clearMfaFlow/);
const start=app.indexOf('  let mfaFlow=null,mfaEpoch=0;'),end=app.indexOf('  function clearToast()',start);
assert.ok(start>=0&&end>start,'actual controller extract');
const source=app.slice(start,end);
function setup(opts={}){
 const user={id:'a',email_confirmed_at:'2026-12-01',is_anonymous:false};
 const state={user:{...user,...opts.user},view:'app'};
 let generation=0,rendered='',removed=0,aal='aal1';
 const calls=[];
 const current=()=>state.user;
 const auth={getUser:async()=>({data:{user:current()}}),mfa:{
  listFactors:async()=>{if(opts.failList)throw Error('offline');return {data:{totp:opts.verified?[{id:'existing',status:'verified'}]:[]}};},
  getAuthenticatorAssuranceLevel:async()=>{if(opts.failAfterVerify&&aal==='aal2')throw Error('offline');return {data:{currentLevel:aal}};},
  enroll:async()=>{calls.push('enroll');if(opts.failEnroll)throw Error('offline');if(opts.switchEnroll)state.user={...user,id:'b'};return {data:{id:'fixture-factor',totp:{secret:'<fixture-only>'}}};},
  challenge:async()=>{calls.push('challenge');if(opts.switchChallenge)state.user={...user,id:'b'};return{data:{id:'fixture-challenge'}};},
  verify:async()=>{calls.push('verify');if(opts.failVerify)throw Error('offline');if(opts.emptyVerify)return null;if(opts.waitVerify)await opts.waitVerify;if(opts.rejectCode)return {error:{message:'do not expose backend details'}};aal='aal2';return {data:{}};}
 }};
 const deps={state,sb:{auth},readWithDeadline:task=>task(),mfaSetupEnabled:opts.enabled!==false,isAnon:()=>!!state.user?.is_anonymous,document:{getElementById:()=>({remove(){removed++},reset(){}})},notice:m=>m,button:l=>l,e:s=>String(s).replaceAll('<','&lt;').replaceAll('>','&gt;'),setView:v=>state.view=v,toast:m=>calls.push(m)};
 Object.defineProperty(deps,'accountLoadGeneration',{get:()=>generation});
 let api;deps.render=()=>{rendered=api.mfaSecurityView();};
 api=Function('deps','with(deps){'+source+';return {openMfaSecurity,enrollMfa,verifyMfa,mfaSecurityView,clearMfaFlow,mfaAvailable};}')(deps);
 return {api,state,calls,rendered:()=>rendered,removed:()=>removed};
}
const form=code=>({elements:{code:{value:code}}});
async function run(){
 const off=setup({enabled:false});await off.api.openMfaSecurity();assert.equal(off.state.view,'app');
 const anon=setup({user:{is_anonymous:true}});assert.equal(anon.api.mfaAvailable(),false);
 const normal=setup();await normal.api.openMfaSecurity();await normal.api.enrollMfa();assert.match(normal.rendered(),/&lt;fixture-only&gt;/);assert.doesNotMatch(JSON.stringify(normal.state),/fixture-only/);
 await assert.rejects(normal.api.verifyMfa(form('bad')),/sei cifre/);
 const input=form('123456');await normal.api.verifyMfa(input);assert.equal(input.elements.code.value,'');assert.doesNotMatch(normal.rendered(),/fixture-only/);assert.match(normal.rendered(),/Sessione verificata/);assert.deepEqual(normal.calls.slice(0,3),['enroll','challenge','verify']);
 const existing=setup({verified:true});await existing.api.openMfaSecurity();assert.match(existing.rendered(),/Secondo fattore configurato/);await existing.api.verifyMfa(form('123456'));assert.ok(!existing.calls.includes('enroll'));
 const stale=setup({switchChallenge:true});await stale.api.openMfaSecurity();await stale.api.enrollMfa();await stale.api.verifyMfa(form('123456'));assert.ok(!stale.calls.includes('verify'));assert.doesNotMatch(stale.api.mfaSecurityView(),/fixture-only/);
 const swap=setup({switchEnroll:true});await swap.api.openMfaSecurity();await swap.api.enrollMfa();assert.doesNotMatch(swap.api.mfaSecurityView(),/fixture-only/);
 const rejected=setup({rejectCode:true});await rejected.api.openMfaSecurity();await rejected.api.enrollMfa();await assert.rejects(rejected.api.verifyMfa(form('123456')),/Codice non valido/);
 const unavailable=setup({failList:true});await assert.rejects(unavailable.api.openMfaSecurity());await unavailable.api.enrollMfa();assert.ok(!unavailable.calls.includes('enroll'));assert.match(unavailable.rendered(),/Ricarica stato/);
 const uncertain=setup({failEnroll:true});await uncertain.api.openMfaSecurity();await assert.rejects(uncertain.api.enrollMfa(),/Esito della configurazione non verificato/);await uncertain.api.enrollMfa();assert.equal(uncertain.calls.filter(x=>x==='enroll').length,1);assert.match(uncertain.rendered(),/Ricarica stato/);
 const assuranceLost=setup({failAfterVerify:true});await assuranceLost.api.openMfaSecurity();await assuranceLost.api.enrollMfa();await assuranceLost.api.verifyMfa(form('123456'));assert.match(assuranceLost.rendered(),/Ricarica stato/);assert.doesNotMatch(assuranceLost.rendered(),/fixture-only/);await assuranceLost.api.verifyMfa(form('123456'));assert.equal(assuranceLost.calls.filter(x=>x==='verify').length,1);
 for(const opt of [{failVerify:true},{emptyVerify:true}]){
  const uncertain=setup(opt);await uncertain.api.openMfaSecurity();await uncertain.api.enrollMfa();await assert.rejects(uncertain.api.verifyMfa(form('123456')),/Esito della verifica non accertato/);assert.doesNotMatch(uncertain.rendered(),/fixture-only/);await uncertain.api.verifyMfa(form('123456'));assert.equal(uncertain.calls.filter(x=>x==='verify').length,1);assert.match(uncertain.rendered(),/Ricarica stato/);
 }
 let release;const concurrent=setup({waitVerify:new Promise(r=>release=r)});await concurrent.api.openMfaSecurity();await concurrent.api.enrollMfa();const first=concurrent.api.verifyMfa(form('123456')),second=concurrent.api.verifyMfa(form('123456'));await second;release();await first;await concurrent.api.verifyMfa(form('123456'));assert.equal(concurrent.calls.filter(x=>x==='challenge').length,1);assert.equal(concurrent.calls.filter(x=>x==='verify').length,1);
 normal.api.clearMfaFlow();assert.ok(normal.removed()>0);assert.doesNotMatch(normal.api.mfaSecurityView(),/fixture-only/);
 console.log('PASS: optional MFA controller with simulated Auth; factual no-show structural contract; no live enrollment');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
