'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const sql=fs.readFileSync(path.join(__dirname,'..','database/gooddiner_signup_captcha.sql'),'utf8');
assert.match(sql,/before insert on auth\.users/);
assert.match(sql,/before update of raw_user_meta_data on auth\.users/);
assert.match(sql,/new\.raw_user_meta_data := new\.raw_user_meta_data - 'gd_signup_receipt' - 'gd_invite' - 'gd_invite_purpose'/);
assert.match(sql,/consumed_at is null for update/);
assert.match(sql,/consumed_at is null and expires_at>pg_catalog\.clock_timestamp\(\)/);
assert.match(sql,/challenge_hash text not null unique/);
assert.match(sql,/revoke all on function public\.gd_issue_signup_receipt\(text,text\) from public,anon,authenticated,supabase_auth_admin/);
(async()=>{
 const {signupProofHandler}=await import('../supabase/functions/gooddiner-signup-proof/handler.mjs');
 const now=Date.now(),receipt='a'.repeat(64),origin='https://www.gooddiner.it';
 let issued=0,verdict={success:true,hostname:'www.gooddiner.it',action:'signup',challenge_ts:new Date(now).toISOString()},fail=false;
 const fetcher=async(url,opts)=>{assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');assert.equal(JSON.parse(opts.body).response,'fixture-token');assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');assert.equal(opts.cache,'no-store');if(fail)throw Error('offline');return new Response(JSON.stringify(verdict));};
 const handler=signupProofHandler({secret:'fixture-only',now:()=>now,fetcher,issue:async(email,hash)=>{assert.equal(email,'a@example.test');assert.match(hash,/^[a-f0-9]{64}$/);issued++;return receipt;}});
 const req=(o=origin,p={email:' A@example.test ',captcha_token:'fixture-token'})=>new Request('https://example.test',{method:'POST',headers:{origin:o,'content-type':'application/json'},body:JSON.stringify(p)});
 let r=await handler(req());assert.equal(r.status,200);assert.equal((await r.json()).receipt,receipt);assert.equal(issued,1);
 for(const patch of [{success:false},{hostname:'other.example'},{action:'login'},{challenge_ts:new Date(now-300001).toISOString()},{challenge_ts:'invalid'}]){
  const original=verdict;verdict={...verdict,...patch};assert.equal((await handler(req())).status,403);verdict=original;
 }
 assert.equal((await handler(req('https://evil.example'))).status,403);
 assert.equal((await handler(req(origin,{email:'a@example.test'}))).status,400);
 assert.equal((await handler(req(origin,{email:'a@example.test',captcha_token:'fixture-token',password:'unexpected-fixture'}))).status,400);
 assert.equal((await handler(new Request('https://example.test',{method:'POST',headers:{origin,'content-type':'application/json-invalid'},body:'{}'}))).status,415);
 assert.equal((await handler(req(origin,{email:'a@example.test',captcha_token:'x'.repeat(5000)}))).status,400);
 fail=true;assert.equal((await handler(req())).status,503);assert.equal(issued,1);
 console.log('PASS: signup-only proof endpoint, hostname/action/time validation, malformed and unavailable provider fail closed');
})().catch(e=>{console.error(e);process.exitCode=1;});

const app=fs.readFileSync(path.join(__dirname,'..','official.js'),'utf8');
assert.match(app,/signupCaptchaRequired===true/);
assert.match(app,/gd_signup_receipt:receipt/);
assert.equal((app.match(/await signupReceipt\(form,email\)/g)||[]).length,2);
assert.doesNotMatch(app,/captchaSlot\('(login|recover|resend)'\)/);
assert.doesNotMatch(app,/captchaToken:captcha/);
assert.doesNotMatch(fs.readFileSync(path.join(__dirname,'..','studio/index.html'),'utf8'),/captcha|turnstile/i);
