'use strict';
// A single authorized SMTP integration probe, not a queue worker or public API.
// All credentials remain in the dedicated Vercel QA environment.
const {previewOrigin,previewDatabase}=require('../workers/booking-email/qa-environment.cjs');
const {renderBookingEmail}=require('../workers/booking-email/templates.cjs');
const id='smtp-2026-12-21',ref='mjyrzssdsxojbbahaome',branch='qa/smtp-one-shot-dec21';
function keyHeaders(key){
 if(typeof key!=='string')return null;
 if(/^sb_secret_[A-Za-z0-9_-]+$/.test(key))return {apikey:key};
 try{
  const parts=key.split('.');
  if(parts.length!==3)return null;
  const claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
  if(claims.role!=='service_role'||claims.ref!==ref)return null;
  return {apikey:key,Authorization:'Bearer '+key};
 }catch{return null;}
}
async function run({env=process.env,fetchImpl=globalThis.fetch,loadMailer=()=>require('nodemailer'),readLogo=()=>require('node:fs').readFileSync(require('node:path').join(__dirname,'../icons/icon-180.png'))}={}){
 if(env.GD_BOOKING_MAIL_QA_SMTP_PROBE!==id)return 'not_armed';
 const origin=previewOrigin(env),db=previewDatabase(env),headers=keyHeaders(env.GD_BOOKING_MAIL_QA_DB_KEY);
 const recipient=String(env.GD_BOOKING_MAIL_QA_RECIPIENTS||'').trim().toLowerCase();
 if(!origin||db?.ref!==ref||env.VERCEL_GIT_COMMIT_REF!==branch||
   env.GD_BOOKING_MAIL_QA_ENABLED!=='false'||env.GD_BOOKING_MAIL_ENABLED!=='false'||
   !headers||!env.GD_BOOKING_MAIL_SMTP_USER||!env.GD_BOOKING_MAIL_SMTP_PASSWORD||
   !/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(recipient))return 'preflight_blocked';
 const url=db.url+'/rest/v1/gd_qa_smtp_probe';
 const call=(method,suffix,body,prefer)=>fetchImpl(url+suffix,{method,headers:{...headers,'Content-Type':'application/json',Prefer:prefer},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(8000)});
 let claim;
 try{claim=await call('POST','',{id,state:'claimed'},'return=minimal');}catch{return 'claim_uncertain_no_send';}
 if(claim.status===409)return 'already_claimed_no_send';
 if(claim.status!==201)return 'claim_rejected_no_send';
 let transport,state='uncertain';
 try{
  const message=renderBookingEmail({audience:'customer',kind:'confirmed',booking_status:'confirmed',restaurant:'GoodDiner QA - prenotazione fittizia',starts_at:'2026-12-22T18:00:00Z',party:2,booking_id:'00000000-0000-4000-8000-000000000001'},{qaOrigin:origin});
  transport=loadMailer().createTransport({host:'smtp.mail.me.com',port:587,secure:false,requireTLS:true,auth:{user:env.GD_BOOKING_MAIL_SMTP_USER,pass:env.GD_BOOKING_MAIL_SMTP_PASSWORD},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:15000,tls:{minVersion:'TLSv1.2'},disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false});
  const result=await transport.sendMail({...message,from:{name:'GoodDiner',address:'info@gooddiner.it'},to:recipient,envelope:{from:'info@gooddiner.it',to:[recipient]},subject:'[TEST SMTP] '+message.subject,attachments:[{filename:'gooddiner.png',content:readLogo(),contentType:'image/png',cid:'gooddiner-booking-qa-logo'}]});
  state=Array.isArray(result.accepted)&&result.accepted.length===1&&String(result.accepted[0]).toLowerCase()===recipient&&!(result.rejected||[]).length?'accepted':'uncertain';
 }catch{state='uncertain';}finally{try{transport?.close();}catch{}}
 try{
  const ack=await call('PATCH','?id=eq.'+id+'&state=eq.claimed',{state,finished_at:new Date().toISOString()},'return=representation');
  if(!ack.ok)return state+'_ack_unverified';
  const rows=await ack.json();
  if(!Array.isArray(rows)||rows.length!==1||rows[0].state!==state)return state+'_ack_unverified';
 }catch{return state+'_ack_unverified';}
 return state;
}
module.exports={run,keyHeaders};
if(require.main===module)run().then(status=>{
 console.log('GOODDINER_QA_SMTP_PROBE '+status);
 if(!['not_armed','accepted','already_claimed_no_send'].includes(status))process.exitCode=1;
}).catch(()=>{console.log('GOODDINER_QA_SMTP_PROBE internal_error');process.exitCode=1;});
