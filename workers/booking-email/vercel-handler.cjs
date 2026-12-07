'use strict';
// Vercel preview only. No path to the live queue.
const {timingSafeEqual}=require('node:crypto');
const {processOne}=require('./worker.cjs');
const {previewOrigin,previewDatabase}=require('./qa-environment.cjs');
const {renderBookingEmail}=require('./templates.cjs');
const fs=require('node:fs');
const path=require('node:path');
function qaConfig(env){
 if(env.VERCEL_ENV!=='preview'||env.GD_BOOKING_MAIL_QA_ENABLED!=='true'||env.GD_BOOKING_MAIL_ENABLED==='true')return null;
 const origin=previewOrigin(env),database=previewDatabase(env);
 if(!origin||!database)return null;
 const allowed=new Set(String(env.GD_BOOKING_MAIL_QA_RECIPIENTS||'').split(',').map(x=>x.trim().toLowerCase()).filter(x=>/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(x)));
 if(!allowed.size||allowed.size>5||!env.GD_BOOKING_MAIL_QA_DB_KEY)return null;
 return {db:database.url,origin,allowed,key:env.GD_BOOKING_MAIL_QA_DB_KEY};
}
function authorized(req,secret){
 if(typeof secret!=='string'||secret.length<32)return false;
 const a=Buffer.from(String(req.headers.authorization||'')),b=Buffer.from('Bearer '+secret);
 return a.length===b.length&&timingSafeEqual(a,b);
}
function makeHandler({env=process.env,fetchImpl=globalThis.fetch,loadMailer=()=>require('nodemailer')}={}){
 return async function(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({error:'method'});}
  if(!authorized(req,env.GD_BOOKING_MAIL_CRON_SECRET))return res.status(401).json({error:'unauthorized'});
  const qa=qaConfig(env);if(!qa||req.headers.host!==new URL(qa.origin).host)return res.status(503).json({error:'qa_disabled_or_not_isolated'});
  if(!env.GD_BOOKING_MAIL_SMTP_USER||!env.GD_BOOKING_MAIL_SMTP_PASSWORD)return res.status(503).json({error:'not_configured'});
  let transport;
  try{
   const mailer=loadMailer();
   transport=mailer.createTransport({host:'smtp.mail.me.com',port:587,secure:false,requireTLS:true,auth:{user:env.GD_BOOKING_MAIL_SMTP_USER,pass:env.GD_BOOKING_MAIL_SMTP_PASSWORD},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:15000,tls:{minVersion:'TLSv1.2'},disableFileAccess:true,disableUrlAccess:true});
   const rpc=async(name,body)=>{
    const key=qa.key;
    const r=await fetchImpl(qa.db+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw Error('mail_rpc_failure');
    return await r.json();
   };
   const result=await processOne({rpc,render:row=>renderBookingEmail(row,{qaOrigin:qa.origin}),send:message=>{if(!qa.allowed.has(String(message.to).toLowerCase()))throw Object.assign(Error('QA recipient blocked'),{permanent:true});return transport.sendMail({from:{name:'GoodDiner',address:'noreply@gooddiner.it'},...message,subject:'[TEST] '+message.subject,attachments:[{filename:'gooddiner.png',content:fs.readFileSync(path.join(__dirname,'../../icons/icon-180.png')),contentType:'image/png',cid:'gooddiner-booking-qa-logo'}]});}});
   return res.status(200).json(result);
  }catch{return res.status(503).json({error:'worker_failure'});}
  finally{try{transport?.close();}catch{}}
 };
}
module.exports={makeHandler,authorized,qaConfig};
