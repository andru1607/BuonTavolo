'use strict';
// Read-only hosted QA transport preflight. Does not claim an outbox row or send mail.
const {previewOrigin,previewDatabase}=require('../workers/booking-email/qa-environment.cjs');
const {keyHeaders}=require('../workers/booking-email/vercel-handler.cjs');
async function run({env=process.env,fetchImpl=globalThis.fetch,loadMailer=()=>require('nodemailer')}={}){
 if(env.GD_BOOKING_MAIL_QA_PREFLIGHT!=='verify-2026-12-23')return 'not_armed';
 const origin=previewOrigin(env),db=previewDatabase(env),headers=keyHeaders(env.GD_BOOKING_MAIL_QA_DB_KEY);
 if(!origin||db?.ref!=='mjyrzssdsxojbbahaome'||env.VERCEL_GIT_COMMIT_REF!=='feat/booking-email-communications'||env.GD_BOOKING_MAIL_ENABLED!=='false'||env.GD_BOOKING_MAIL_QA_ENABLED!=='false'||env.GD_BOOKING_MAIL_QA_SMTP_PROBE!=='disabled'||!headers||!env.GD_BOOKING_MAIL_SMTP_USER||!env.GD_BOOKING_MAIL_SMTP_PASSWORD)return 'blocked';
 let transport;
 try{
  const res=await fetchImpl(db.url+'/rest/v1/rpc/gooddiner_booking_email_stats',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(8000)});
  if(!res.ok)return 'db_rejected';
  const stats=await res.json();
  if(stats?.enabled!==true||typeof stats.counts!=='object'||Object.values(stats.counts).some(n=>n!==0))return 'outbox_not_empty_or_disabled';
  transport=loadMailer().createTransport({host:'smtp.mail.me.com',port:587,secure:false,requireTLS:true,auth:{user:env.GD_BOOKING_MAIL_SMTP_USER,pass:env.GD_BOOKING_MAIL_SMTP_PASSWORD},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:15000,tls:{minVersion:'TLSv1.2'},logger:false,debug:false});
  return await transport.verify()===true?'db_and_smtp_verified':'smtp_not_verified';
 }catch{return 'transport_failed';}finally{try{transport?.close()}catch{}}
}
module.exports={run};
if(require.main===module)run().then(status=>{console.log('GOODDINER_QA_MAIL_PREFLIGHT '+status);if(!['not_armed','db_and_smtp_verified'].includes(status))process.exitCode=1;}).catch(()=>{console.log('GOODDINER_QA_MAIL_PREFLIGHT failed');process.exitCode=1;});
