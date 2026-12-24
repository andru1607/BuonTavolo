'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const sql=read('database/candidates/gooddiner_business_invite_outbox.sql');
const {processOne,qaConfig}=require('../workers/business-invite/qa-mail.cjs');
assert.match(sql,/intake_enabled boolean not null default false/);
assert.match(sql,/mail_enabled boolean not null default false/);
assert.match(sql,/vault.create_secret\(code/);
assert.match(sql,/p_payload->'verified' is distinct from 'true'::jsonb/);
assert.match(sql,/unique\(lead_id,kind\)/);
assert.match(sql,/verification_note/);
assert.match(sql,/state='leased' and lease_until<=now\(\)/);
assert.equal(qaConfig({VERCEL_ENV:'production',GD_BUSINESS_INVITE_MAIL_QA_ENABLED:'true'}),null);
(async()=>{
 const row={id:'fixture',lease:'lease',email:'qa@example.invalid',kind:'invite',code:'a'.repeat(32)};
 const cases=[{allowed:new Set([row.email]),send:async()=>({accepted:[row.email],rejected:[]}),want:'accepted'},{allowed:new Set(),send:async()=>{throw Error('must not send')},want:'failed'},{allowed:new Set([row.email]),send:async()=>{throw Error('SMTP timeout')},want:'uncertain'}];
 for(const c of cases){const calls=[];const rpc=async(n,p)=>{calls.push({n,p});return n.endsWith('claim')?row:true};assert.deepEqual(await processOne({rpc,send:c.send,allowed:c.allowed}),{result:c.want});assert.equal(calls.length,2);assert.equal(calls[1].p.p_result,c.want);}
 console.log('PASS invitation approval, outbox safety and QA-only mock email delivery');
})().catch(e=>{console.error(e);process.exitCode=1});
