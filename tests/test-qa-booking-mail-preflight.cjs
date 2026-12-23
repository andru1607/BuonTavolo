'use strict';
const assert=require('node:assert/strict');
const {run}=require('../scripts/qa-booking-mail-preflight.cjs');
const env={GD_BOOKING_MAIL_QA_PREFLIGHT:'verify-2026-12-23',VERCEL_ENV:'preview',VERCEL_PROJECT_ID:'prj_Em2AcB5QM9DLRHbcI8c8hVf0WVzS',VERCEL_URL:'gooddiner-qa-fixture-alexs-projects-6caacd12.vercel.app',VERCEL_GIT_COMMIT_REF:'feat/booking-email-communications',GD_BOOKING_MAIL_QA_PROJECT_REF:'mjyrzssdsxojbbahaome',GD_BOOKING_MAIL_QA_DB_URL:'https://mjyrzssdsxojbbahaome.supabase.co',GD_BOOKING_MAIL_QA_DB_KEY:'sb_secret_fixture_only',GD_BOOKING_MAIL_ENABLED:'false',GD_BOOKING_MAIL_QA_ENABLED:'false',GD_BOOKING_MAIL_QA_SMTP_PROBE:'disabled',GD_BOOKING_MAIL_SMTP_USER:'fixture',GD_BOOKING_MAIL_SMTP_PASSWORD:'fixture'};
(async()=>{
 let calls=0,verifies=0,sends=0;
 const fetchImpl=async(url,opt)=>{calls++;assert.ok(url.endsWith('/gooddiner_booking_email_stats'));assert.equal(opt.headers.Authorization,undefined);return {ok:true,json:async()=>({enabled:true,counts:{}})}};
 const loadMailer=()=>({createTransport:()=>({verify:async()=>{verifies++;return true},sendMail:async()=>{sends++;throw Error('must not send')},close(){}})});
 for(const patch of [{VERCEL_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'other'},{GD_BOOKING_MAIL_QA_ENABLED:'true'},{GD_BOOKING_MAIL_ENABLED:'true'},{GD_BOOKING_MAIL_QA_SMTP_PROBE:'armed'},{GD_BOOKING_MAIL_QA_DB_URL:'https://ixczkhmvbjszgmlqznlk.supabase.co'}])assert.equal(await run({env:{...env,...patch},fetchImpl,loadMailer}),'blocked');
 assert.equal(await run({env:{...env,GD_BOOKING_MAIL_QA_PREFLIGHT:''},fetchImpl,loadMailer}),'not_armed');
 assert.equal(calls,0);assert.equal(verifies,0);
 assert.equal(await run({env,fetchImpl,loadMailer}),'db_and_smtp_verified');assert.equal(calls,1);assert.equal(verifies,1);assert.equal(sends,0);
 assert.equal(await run({env,fetchImpl:async()=>({ok:true,json:async()=>({enabled:true,counts:{queued:1}})}),loadMailer}),'outbox_not_empty_or_disabled');assert.equal(verifies,1);
 console.log('PASS QA mail read-only preflight, exact scope and zero sends');
})().catch(()=>process.exitCode=1);
