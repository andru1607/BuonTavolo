'use strict';
// Read-only QA probe, never claims jobs or sends mail. Keep outside production API routes.
function gates(env,host){
 const deployment=env.VERCEL_URL||'';
 return {preview:env.VERCEL_ENV==='preview',project:env.VERCEL_PROJECT_ID==='prj_Em2AcB5QM9DLRHbcI8c8hVf0WVzS',
 host:/^gooddiner(?:-qa)?-[a-z0-9][a-z0-9-]*-alexs-projects-6caacd12\.vercel\.app$/.test(deployment)&&host===deployment,
 armed:env.GD_BUSINESS_INVITE_SMTP_PREFLIGHT==='verify-2026-12-24',
 isolated:env.GD_BOOKING_MAIL_QA_DB_URL==='https://mjyrzssdsxojbbahaome.supabase.co'};
}
function makeHandler({env=process.env,loadMailer=()=>require('nodemailer')}={}){
 return async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');if(req.method!=='GET')return res.status(405).json({error:'method'});
 const checks=gates(env,req.headers.host);
 if(Object.values(checks).some(x=>!x))return res.status(503).json({ready:false,stage:'qa_gate',gates:checks});
 if(!env.GD_BOOKING_MAIL_SMTP_USER||!env.GD_BOOKING_MAIL_SMTP_PASSWORD)return res.status(503).json({ready:false,stage:'smtp_config'});
 let transport;try{
 transport=loadMailer().createTransport({host:'smtp.mail.me.com',port:587,secure:false,requireTLS:true,auth:{user:env.GD_BOOKING_MAIL_SMTP_USER,pass:env.GD_BOOKING_MAIL_SMTP_PASSWORD},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:12000,tls:{minVersion:'TLSv1.2'},disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false});
 if(await transport.verify()!==true)return res.status(503).json({ready:false,stage:'smtp_not_verified',sent:0});
 return res.status(200).json({ready:true,stage:'smtp_auth_verified',sent:0});
 }catch(err){return res.status(503).json({ready:false,stage:['EAUTH','ETIMEDOUT','ECONNECTION','ESOCKET','ETLS','EDNS'].includes(err?.code)?err.code:'smtp_error',sent:0});}finally{try{transport?.close()}catch{}}
 };
}
module.exports={makeHandler,gates};
