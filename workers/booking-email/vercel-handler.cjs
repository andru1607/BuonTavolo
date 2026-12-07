'use strict';
// Candidate Node.js adapter. Not exposed as a Vercel function until dependency lock,
// secret setup and isolated delivery tests have passed.
const {timingSafeEqual}=require('node:crypto');
const {processOne}=require('./worker.cjs');
const db='https://ixczkhmvbjszgmlqznlk.supabase.co';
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
  if(env.GD_BOOKING_MAIL_ENABLED!=='true')return res.status(503).json({error:'disabled'});
  if(!env.GD_BOOKING_MAIL_DB_KEY||!env.GD_BOOKING_MAIL_SMTP_USER||!env.GD_BOOKING_MAIL_SMTP_PASSWORD)return res.status(503).json({error:'not_configured'});
  let transport;
  try{
   const mailer=loadMailer();
   transport=mailer.createTransport({host:'smtp.mail.me.com',port:587,secure:false,requireTLS:true,auth:{user:env.GD_BOOKING_MAIL_SMTP_USER,pass:env.GD_BOOKING_MAIL_SMTP_PASSWORD},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:15000,tls:{minVersion:'TLSv1.2'},disableFileAccess:true,disableUrlAccess:true});
   const rpc=async(name,body)=>{
    const key=env.GD_BOOKING_MAIL_DB_KEY;
    const r=await fetchImpl(db+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw Error('mail_rpc_failure');
    return await r.json();
   };
   const result=await processOne({rpc,send:message=>transport.sendMail({from:{name:'GoodDiner',address:'noreply@gooddiner.it'},replyTo:'assistenza@gooddiner.it',...message})});
   return res.status(200).json(result);
  }catch{return res.status(503).json({error:'worker_failure'});}
  finally{try{transport?.close();}catch{}}
 };
}
module.exports={makeHandler,authorized};
