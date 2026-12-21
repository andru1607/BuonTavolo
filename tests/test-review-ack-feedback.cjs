'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const source=fs.readFileSync('official.js','utf8'),a=source.indexOf('  async function publishReview(form)'),b=source.indexOf('  async function submitPrivacyRequest(form)',a);
assert.ok(a>=0&&b>a);
const harness=new Function(source.slice(a,b)+
'let accountLoadGeneration=1;const personalReviewsEnabled=true,structuredReviewsEnabled=false;'+
'const state={user:{id:"merchant-a"},side:"merchant",merchantLicense:{is_usable:true},reviewVisit:"visit-a",visits:[{id:"visit-a",restaurant_id:"venue-a",status:"confirmed"}],reviews:[],view:"review-compose"};'+
'const venue={id:"venue-a"},verifiedRestaurant=()=>venue,guestReasons=[],messages=[],calls=[];let write,read;'+
'const sb={rpc:(name,args)=>{calls.push(name);return new Promise(resolve=>{write=resolve;});}};'+
'const toast=m=>messages.push(m),refresh=()=>{accountLoadGeneration++;calls.push("refresh");return new Promise(resolve=>{read=resolve;});};'+
'const form={elements:{rating:{value:"8"},comment:{value:"Comportamento corretto"}}};'+
'return {state,messages,calls,submit:()=>publishReview(form),ack:error=>write({error}),done:value=>read(value),swap:()=>{accountLoadGeneration++;state.user={id:"merchant-b"};state.reviewVisit=null;messages.length=0;}};');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
 const h=harness(),p=h.submit();assert.equal(h.messages.length,0);h.ack(null);await tick();assert.deepEqual(h.calls,['publish_guest_review','refresh']);assert.match(h.messages[0],/^Recensione inviata/);assert.equal(h.state.reviewVisit,null);h.done(true);await p;assert.equal(h.messages.at(-1),'Recensione inviata.');
 const off=harness(),q=off.submit();off.ack(null);await tick();off.done(false);await q;assert.match(off.messages.at(-1),/senza reinviarla/);
 const fail=harness(),r=fail.submit();fail.ack({message:'fixture'});await assert.rejects(r,/non salvata/);assert.equal(fail.messages.length,0);assert.equal(fail.calls.length,1);
 const stale=harness(),t=stale.submit();stale.swap();stale.ack(null);await t;assert.equal(stale.messages.length,0);assert.equal(stale.calls.length,1);
 const change=harness(),u=change.submit();change.ack(null);await tick();change.swap();change.done(true);await u;assert.equal(change.messages.length,0);
 console.log('PASS review receipt feedback before refresh; failure and account switch do not claim success');
})().catch(e=>{console.error(e);process.exitCode=1;});
