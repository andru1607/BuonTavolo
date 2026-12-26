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
 const now=Date.parse('2026-12-26T12:00:00.000Z');
 const row={id:'00000000-0000-4000-8000-000000000001',lease:'00000000-0000-4000-8000-000000000002',email:'qa@example.invalid',kind:'invite',code:'a'.repeat(32),expires_at:'2026-12-30T12:00:00.000Z'};
 const cases=[{allowed:new Set([row.email]),send:async(mail)=>{assert.match(mail.subject,/^\[TEST\]/);assert.match(mail.text,/Valido fino al/);assert.doesNotMatch(mail.text+mail.html,/https?:\/\/|href=/i);return {accepted:[row.email],rejected:[]}},want:'accepted'},{allowed:new Set(),send:async()=>{throw Error('must not send')},want:'failed'},{allowed:new Set([row.email]),send:async()=>{throw Error('SMTP timeout')},want:'uncertain'}];
 for(const c of cases){const calls=[];const rpc=async(n,p)=>{calls.push({n,p});return n.endsWith('claim')?row:true};assert.deepEqual(await processOne({rpc,send:c.send,allowed:c.allowed,now:()=>now}),{result:c.want});assert.equal(calls.length,2);assert.equal(calls[1].p.p_result,c.want);}
 assert.match(sql,/'expires_at',to_char\(m\.expires_at/);
 for(const bad of [{...row,expires_at:undefined},{...row,expires_at:'2026-12-25T12:00:00.000Z'},{...row,code:'bad'}]){
  let sent=0,ack;const rpc=async(n,p)=>n.endsWith('claim')?bad:(ack=p,true);
  assert.deepEqual(await processOne({rpc,send:async()=>{sent++},allowed:new Set([row.email]),now:()=>now}),{result:'failed'});assert.equal(sent,0);assert.equal(ack.p_result,'failed');
 }
 let sent=0;await assert.rejects(processOne({rpc:async()=>({...row,id:'bad'}),send:async()=>{sent++},allowed:new Set([row.email]),now:()=>now}),/Invalid queue identity/);assert.equal(sent,0);
 const receipt={...row,kind:'received',code:null};
 assert.deepEqual(await processOne({rpc:async(n)=>n.endsWith('claim')?receipt:true,send:async(mail)=>{assert.match(mail.subject,/Richiesta di invito ricevuta/);assert.doesNotMatch(mail.text+mail.html,/https?:\/\/|href=/i);return {accepted:[row.email],rejected:[]}},allowed:new Set([row.email]),now:()=>now}),{result:'accepted'});
 await assert.rejects(processOne({rpc:async(n)=>n.endsWith('claim')?row:false,send:async()=>({accepted:[row.email],rejected:[]}),allowed:new Set([row.email]),now:()=>now}),/Ack failed/);
 console.log('BUSINESS_MAIL_WORKER_CONTRACT_PASS: receipt/invite rendering, expiration, malformed identity, allowlist, uncertain delivery and acknowledgement; mocks only');
})().catch(e=>{console.error(e);process.exitCode=1});
