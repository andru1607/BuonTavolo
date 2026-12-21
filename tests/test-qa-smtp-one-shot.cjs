'use strict';
const assert=require('node:assert/strict');
const {run,keyHeaders}=require('../scripts/qa-smtp-one-shot.cjs');
const ref='mjyrzssdsxojbbahaome',recipient='qa@example.invalid',id='smtp-2026-12-21';
const env={VERCEL_ENV:'preview',VERCEL_PROJECT_ID:'prj_Em2AcB5QM9DLRHbcI8c8hVf0WVzS',VERCEL_URL:'gooddiner-qa-fixture-alexs-projects-6caacd12.vercel.app',VERCEL_GIT_COMMIT_REF:'qa/smtp-one-shot-dec21',GD_BOOKING_MAIL_QA_PROJECT_REF:ref,GD_BOOKING_MAIL_QA_DB_URL:'https://'+ref+'.supabase.co',GD_BOOKING_MAIL_QA_ENABLED:'false',GD_BOOKING_MAIL_ENABLED:'false',GD_BOOKING_MAIL_QA_SMTP_PROBE:id,GD_BOOKING_MAIL_QA_DB_KEY:'sb_secret_fixture_only',GD_BOOKING_MAIL_SMTP_USER:'fixture@example.invalid',GD_BOOKING_MAIL_SMTP_PASSWORD:'fixture-only',GD_BOOKING_MAIL_QA_RECIPIENTS:recipient};
let n=0;const ck=(actual,expected)=>{assert.deepEqual(actual,expected);n++;};
async function trial(overrides={},scenario={}){
 let calls=[],sends=[],opts=[];
 const status=await run({env:{...env,...overrides},readLogo:()=>Buffer.from('fixture'),fetchImpl:async(url,request)=>{
  assert.ok(url.startsWith(env.GD_BOOKING_MAIL_QA_DB_URL+'/rest/v1/gd_qa_smtp_probe'));assert.equal(request.redirect,'error');
  calls.push({url,method:request.method,headers:request.headers,body:JSON.parse(request.body)});
  if(request.method==='POST'){if(scenario.claimError)throw Error('fixture');return {status:scenario.claimStatus||201};}
  if(scenario.ackError)throw Error('fixture');return {ok:true,json:async()=>[{state:calls.at(-1).body.state}]};
 },loadMailer:()=>({createTransport(o){opts.push(o);return {sendMail:async m=>{sends.push(m);if(scenario.smtpError)throw Error('fixture');return {accepted:[recipient],rejected:[]};},close(){}};}})});
 return {status,calls,sends,opts};
}
(async()=>{
 for(const bad of [{GD_BOOKING_MAIL_QA_SMTP_PROBE:''},{VERCEL_ENV:'production'},{VERCEL_PROJECT_ID:'wrong'},{VERCEL_GIT_COMMIT_REF:'main'},{VERCEL_URL:'www.gooddiner.it'},{GD_BOOKING_MAIL_QA_PROJECT_REF:'ixczkhmvbjszgmlqznlk',GD_BOOKING_MAIL_QA_DB_URL:'https://ixczkhmvbjszgmlqznlk.supabase.co'},{GD_BOOKING_MAIL_QA_ENABLED:'true'},{GD_BOOKING_MAIL_ENABLED:'true'},{GD_BOOKING_MAIL_QA_DB_KEY:'sb_publishable_fake'},{GD_BOOKING_MAIL_QA_RECIPIENTS:'a@example.invalid,b@example.invalid'},{GD_BOOKING_MAIL_SMTP_PASSWORD:''}]){
  const r=await trial(bad);ck([r.calls.length,r.sends.length],[0,0]);ck(r.status,bad.GD_BOOKING_MAIL_QA_SMTP_PROBE===''?'not_armed':'preflight_blocked');
 }
 const legacy='a.'+Buffer.from(JSON.stringify({role:'service_role',ref})).toString('base64url')+'.b';
 ck(keyHeaders(legacy),{apikey:legacy,Authorization:'Bearer '+legacy});
 ck(keyHeaders('a.'+Buffer.from(JSON.stringify({role:'anon',ref})).toString('base64url')+'.b'),null);
 ck(keyHeaders('a.'+Buffer.from(JSON.stringify({role:'service_role',ref:'wrong'})).toString('base64url')+'.b'),null);
 const yes=await trial();ck(yes.status,'accepted');ck(yes.calls.map(c=>c.method),['POST','PATCH']);ck(yes.calls[0].headers.Authorization,undefined);ck(yes.calls[1].body.state,'accepted');
 ck(yes.sends[0].from,{name:'GoodDiner',address:'info@gooddiner.it'});ck(yes.sends[0].envelope,{from:'info@gooddiner.it',to:[recipient]});ck(yes.sends[0].subject.startsWith('[TEST SMTP] '),true);ck(yes.sends[0].html.includes('https://www.gooddiner.it'),false);ck([yes.opts[0].host,yes.opts[0].port,yes.opts[0].requireTLS],['smtp.mail.me.com',587,true]);
 for(const [scenario,status] of [[{claimStatus:409},'already_claimed_no_send'],[{claimStatus:401},'claim_rejected_no_send'],[{claimError:true},'claim_uncertain_no_send']]){const r=await trial({},scenario);ck([r.status,r.sends.length,r.calls.length],[status,0,1]);}
 const uncertain=await trial({},{smtpError:true});ck([uncertain.status,uncertain.sends.length,uncertain.calls[1].body.state],['uncertain',1,'uncertain']);
 const ack=await trial({},{ackError:true});ck([ack.status,ack.sends.length],['accepted_ack_unverified',1]);
 console.log('PASS '+n+' one-shot SMTP guard/ledger/transport assertions; no network or email');
})().catch(e=>{console.error(e);process.exit(1);});
