'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const code = fs.readFileSync(path.join(__dirname,'..','turnstile.js'),'utf8');
const official = fs.readFileSync(path.join(__dirname,'..','official.js'),'utf8');
let current = Date.now();
const statuses = {textContent:''};
const input = {value:''};
let form,slot;
slot = {dataset:{gdCaptcha:'signup'},clientWidth:242,closest:()=>form};
form = {querySelector:s=>s==='[data-gd-captcha]'?slot:s==='[name="captchaToken"]'?input:s==='[data-gd-captcha-status]'?statuses:null};
let callbacks,renderCount=0,resetCount=0,removed=0;
const fakeWindow = {GOODDINER_PUBLIC_CONFIG:{turnstileSiteKey:'test-public-key'},
  turnstile:{render(node,opts){assert.equal(node,slot);assert.equal(opts.size,slot.clientWidth<300?'compact':'flexible');assert.equal(opts['response-field'],false);callbacks=opts;renderCount++;return 'widget-id';},
    reset(id){assert.equal(id,'widget-id');resetCount++;},
    remove(id){assert.equal(id,'widget-id');removed++;}}
};
const document = {querySelectorAll:()=>[slot]};
class Clock extends Date {static now(){return current;}}
vm.runInNewContext(code,{window:fakeWindow,document,Date:Clock});
const captcha = fakeWindow.GoodDinerCaptcha;
assert.equal(captcha.enabled(),true);
assert.throws(()=>captcha.token(form,true),/non pronta/);
captcha.mount();
assert.equal(renderCount,1);
captcha.mount();
assert.equal(renderCount,1,'one widget per DOM slot');
assert.throws(()=>captcha.token(form,true),/Completa la verifica/);
callbacks.callback('valid-once-token');
assert.equal(captcha.token(form,true),'valid-once-token');
assert.match(statuses.textContent,/completata/i);
current+=4*60*1000;
assert.throws(()=>captcha.token(form,true),/scaduta/);
assert.equal(input.value,'');
assert.equal(resetCount,1);
callbacks.callback('second-token');
callbacks['expired-callback']();
assert.equal(input.value,'');
assert.throws(()=>captcha.token(form,true),/Completa la verifica/);
callbacks.callback('third-token');
callbacks['error-callback']();
assert.equal(input.value,'');
assert.match(statuses.textContent,/non è riuscita/);
callbacks.callback('fourth-token');
captcha.resetFor(form);
assert.equal(input.value,'');
assert.equal(resetCount,2);
captcha.cleanup();
assert.equal(removed,1);
const noWindow={GOODDINER_PUBLIC_CONFIG:{turnstileSiteKey:''}};
vm.runInNewContext(code,{window:noWindow,document});
assert.equal(noWindow.GoodDinerCaptcha.enabled(),false);
assert.equal(noWindow.GoodDinerCaptcha.token(form,false),null);
assert.throws(()=>noWindow.GoodDinerCaptcha.token(form,true),/non configurata/);
assert.match(official,/data-gd-captcha-status/);
for (const method of ['signUp','signInWithPassword','resetPasswordForEmail','resend']) assert.match(official,new RegExp('auth\\.'+method+'\\('));
assert.match(official,/gd_signup_receipt:receipt/);
assert.doesNotMatch(official,/captchaToken:captchaToken\(form\)/);
assert.doesNotMatch(code,/sk_live_|service_role|turnstileSecret/);
console.log('PASS: Turnstile fail-closed when configured, widget lifecycle, 4-minute token age, expired/error resets and auth wiring');

// A removed or superseded widget cannot reinsert a token after navigation.
const oldCallbacks=callbacks;
oldCallbacks.callback('late-token');assert.equal(input.value,'');
captcha.mount();assert.equal(renderCount,2);
oldCallbacks.callback('superseded-token');assert.equal(input.value,'');
callbacks.callback('server-verified-fixture');input.value='modified-hidden-field';
assert.throws(()=>captcha.token(form,true),/Completa la verifica/);
callbacks.callback('single-use-fixture');assert.equal(captcha.take(form,true),'single-use-fixture');
assert.throws(()=>captcha.take(form,true),/Completa la verifica/);
const spentCallbacks=callbacks;spentCallbacks.callback('late-after-claim');assert.equal(input.value,'');slot.clientWidth=330;captcha.resetFor(form);assert.equal(renderCount,3);spentCallbacks.callback('late-after-reset');assert.equal(input.value,'');callbacks.callback('renewed-token');assert.equal(captcha.token(form,true),'renewed-token');const retryCallbacks=callbacks;captcha.retryFor(form);assert.equal(renderCount,4);retryCallbacks.callback('late-after-retry');assert.equal(input.value,'');callbacks.callback('cleaned-up-token');captcha.cleanup();assert.equal(input.value,'');
assert.doesNotMatch(fs.readFileSync(path.join(__dirname,'..','studio','index.html'),'utf8'),/turnstile|captcha/i);
console.log('PASS: stale callback isolation, hidden-field tamper detection and one-use challenge claim');
