'use strict';
const assert=require('node:assert/strict');
const {renderBusinessMail}=require('../workers/business-invite/render-mail.cjs');
const now=Date.parse('2026-12-26T12:00:00.000Z'),expiresAt='2026-12-30T12:00:00.000Z',code='a'.repeat(32);
const receipt=renderBusinessMail({kind:'received'});
const invite=renderBusinessMail({kind:'invite',code,now,expiresAt});
for(const mail of [receipt,invite]){
 assert.deepEqual(mail.from,{name:'GoodDiner',address:'info@gooddiner.it'});
 assert.match(mail.text,/Il rispetto è reciproco/);
 assert.equal([...mail.html.matchAll(/href="([^"]+)"/g)].map(x=>x[1]).join(','),'https://www.gooddiner.it/');
 assert.doesNotMatch(mail.html,/<img|<script|<iframe|\bon\w+=|mailto:|https?:\/\/(?!www\.gooddiner\.it\/)/i);
 assert.ok(!mail.to&&!mail.attachments&&!mail.headers);
 assert.doesNotMatch(mail.subject,/[\r\n]/);
}
assert.match(receipt.text,/Non è stato creato un account/);
assert.ok(!receipt.text.includes(code));
assert.match(invite.text,/Codice di invito monouso/);
assert.ok(invite.text.includes(code)&&invite.html.includes(code));
assert.ok(!invite.subject.includes(code));
for(const bad of [{kind:'received',code},{kind:'invite',code:'<img>',now,expiresAt},{kind:'invite',code,now,expiresAt:'2026-12-20T12:00:00.000Z'},{kind:'invite',code,now,expiresAt:'2027-01-30T12:00:00.000Z'},{kind:'invite',code,now},{kind:'invite',code,expiresAt},{kind:'unknown'}])assert.throws(()=>renderBusinessMail(bad));
console.log('BUSINESS_MAIL_RENDER_PASS: two templates, fixed sender/link, no tracking, expiry and malformed invite rejected; no transport');

for(const kind of ['received','invite']){
 const qa=renderBusinessMail({kind,mode:'qa',...(kind==='invite'?{code,now,expiresAt}:{})});
 assert.match(qa.subject,/^\[TEST\]/);assert.match(qa.text,/Messaggio di collaudo/);assert.doesNotMatch(qa.text+qa.html,/https?:\/\/|href=/i);
}
assert.throws(()=>renderBusinessMail({kind:'received',mode:'preview'}));
console.log('BUSINESS_MAIL_QA_RENDER_PASS: explicit test label; no links to production');
