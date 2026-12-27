'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','official.js'),'utf8');
const start=source.indexOf('  async function submitPrivacyRequest('),end=source.indexOf('  async function createDispute(',start);
assert.ok(start>=0&&end>start);
const actionStart=source.indexOf("if(['review-eligibility','review-consent-on','review-consent-off'].includes(name))");
const actionEnd=source.indexOf("if(name==='issue-shared-qr')",actionStart);
assert.ok(actionStart>=0&&actionEnd>actionStart);
function fixture(opts={}){
 const state={user:{id:'qa-a'},side:'customer',privacyRequests:opts.duplicate?[{requester_id:'qa-a',request_kind:'access',status:'received'}]:[],reviewEligibility:{review_allowed:true},qr:{shared:true}};
 let generation=1,inserted=0,rendered=0;
 const messages=[];
 const form={elements:{kind:{value:opts.kind||'access'},details:{value:opts.details||' Fixture '}}};
 const context={state,window:{confirm:()=>true},render:()=>rendered++,toast:m=>messages.push(m),
 sb:{auth:{getUser:async()=>{if(opts.identitySwitch){generation+=2;}return {data:{user:{id:opts.identityWrong?'qa-b':'qa-a'}}};}},
 from:table=>({insert(payload){inserted++;assert.equal(table,'privacy_requests');assert.deepEqual(payload,{requester_id:'qa-a',request_kind:'access',details:'Fixture'});return {select:()=>({single:async()=>{if(opts.lateSwitch)generation+=2;return {data:{id:'qa-r',requester_id:opts.foreign?'qa-b':'qa-a',request_kind:'access',status:'received',created_at:'2026-12-18T12:00Z'},error:opts.fail?{message:'private detail'}:null};}})};}}),
 rpc:async(name,payload)=>{if(opts.lateSwitch)generation+=2;return {data:{review_allowed:false,sharing_requested:false},error:null};}}};
 Object.defineProperty(context,'accountLoadGeneration',{get:()=>generation});
 const run=Function('ctx','with(ctx){'+source.slice(start,end)+';return {submitPrivacyRequest, action:async function(name){'+source.slice(actionStart,actionEnd)+'}};}')(context);
 return {run,state,form,messages,inserted:()=>inserted,rendered:()=>rendered};
}
(async()=>{
 const good=fixture();await good.run.submitPrivacyRequest(good.form);
 assert.equal(good.inserted(),1);assert.equal(good.state.privacyRequests.length,1);assert.equal(good.rendered(),1);
 for(const opts of [{kind:'invalid'},{details:'x'.repeat(501)},{duplicate:true},{identityWrong:true}]){
  const x=fixture(opts);await assert.rejects(x.run.submitPrivacyRequest(x.form));assert.equal(x.inserted(),0);
 }
 const before=fixture({identitySwitch:true});await before.run.submitPrivacyRequest(before.form);assert.equal(before.inserted(),0);
 const late=fixture({lateSwitch:true});await late.run.submitPrivacyRequest(late.form);assert.equal(late.inserted(),1);assert.equal(late.rendered(),0);assert.equal(late.state.privacyRequests.length,0);
 for(const opts of [{foreign:true},{fail:true}]){const x=fixture(opts);await assert.rejects(x.run.submitPrivacyRequest(x.form),/Ricevuta non disponibile/);assert.equal(x.state.privacyRequests.length,0);}
 const revoke=fixture();await revoke.run.action('review-consent-off');assert.equal(revoke.state.reviewEligibility.review_allowed,false);assert.equal(revoke.state.qr,null);assert.match(revoke.messages[0],/prenotazioni restano disponibili/);
 const stale=fixture({lateSwitch:true});await stale.run.action('review-consent-off');assert.equal(stale.state.reviewEligibility.review_allowed,true);assert.equal(stale.rendered(),0);assert.equal(stale.messages.length,0);
 const staleChoice=fixture({lateSwitch:true});await staleChoice.run.action('privacy-choice-off');assert.equal(staleChoice.rendered(),0);assert.equal(staleChoice.state.qr.shared,true);
 console.log('PASS privacy session, receipt and consent isolation with simulated account changes');
})().catch(e=>{console.error(e);process.exitCode=1});
