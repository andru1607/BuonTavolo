'use strict';
// Candidate QA-only mail adapter, never a production mail route.
const {timingSafeEqual}=require('node:crypto');
const QA_REF='mjyrzssdsxojbbahaome',QA_PROJECT='prj_Em2AcB5QM9DLRHbcI8c8hVf0WVzS';
const emailValid=x=>typeof x==='string'&&/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(x);
function authorized(req,secret){if(typeof secret!=='string'||secret.length<32)return false;const a=Buffer.from(String(req.headers.authorization||'')),b=Buffer.from('Bearer '+secret);return a.length===b.length&&timingSafeEqual(a,b)}
function qaConfig(env){
 if(env.VERCEL_ENV!=='preview'||env.VERCEL_PROJECT_ID!==QA_PROJECT||env.VERCEL_GIT_COMMIT_REF!=='feature/business-invite-studio-inbox-dec24'||env.GD_BUSINESS_INVITE_MAIL_QA_ENABLED!=='true')return null;
 const host=env.VERCEL_URL||'';if(!/^gooddiner(?:-qa)?-[a-z0-9][a-z0-9-]*-alexs-projects-6caacd12\.vercel\.app$/.test(host))return null;
 const allowed=new Set(String(env.GD_BUSINESS_INVITE_MAIL_QA_RECIPIENTS||'').split(',').map(x=>x.trim().toLowerCase()).filter(emailValid));
 const key=env.GD_BOOKING_MAIL_QA_DB_KEY||'';let headers;
 if(/^sb_secret_[A-Za-z0-9_-]+$/.test(key))headers={apikey:key};
 else try{const p=key.split('.');const claims=JSON.parse(Buffer.from(p[1],'base64url').toString('utf8'));if(p.length===3&&claims.role==='service_role'&&claims.ref===QA_REF)headers={apikey:key,Authorization:'Bearer '+key}}catch{}
 if(!allowed.size||allowed.size>5||!headers||env.GD_BOOKING_MAIL_QA_DB_URL!=='https://'+QA_REF+'.supabase.co')return null;
 return {host,db:env.GD_BOOKING_MAIL_QA_DB_URL,headers,allowed};
}
const {renderBusinessMail}=require('./render-mail.cjs');
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
function renderMail(row,now=Date.now()){
 try{return renderBusinessMail({kind:row.kind,code:row.code,expiresAt:row.expires_at,now,mode:'qa'})}
 catch{throw Object.assign(Error('Invalid mail payload'),{permanent:true})}
}
async function processOne({rpc,send,allowed,now=Date.now}){
 const row=await rpc('gooddiner_business_invite_claim',{});if(!row)return {result:'empty'};
 if(!uuid(row.id)||!uuid(row.lease))throw Error('Invalid queue identity');
 let result='uncertain';
 try{
  if(!emailValid(row.email)||!allowed.has(row.email.toLowerCase()))throw Object.assign(Error('Recipient blocked'),{permanent:true});
  const mail=renderMail(row,now());const accepted=await send({...mail,to:row.email,messageId:'<gd-invite-'+row.id+'@gooddiner.it>'});
  result=Array.isArray(accepted?.accepted)&&accepted.accepted.length===1&&String(accepted.accepted[0]).toLowerCase()===row.email.toLowerCase()&&!(accepted.rejected||[]).length?'accepted':accepted?.rejected?.length?'failed':'uncertain';
 }catch(e){result=e?.permanent===true||e?.code==='EAUTH'||e?.code==='EENVELOPE'?'failed':'uncertain'}
 if(await rpc('gooddiner_business_invite_ack',{p_id:row.id,p_lease:row.lease,p_result:result})!==true)throw Error('Ack failed');
 return {result};
}
function makeHandler({env=process.env,fetchImpl=globalThis.fetch,loadMailer=()=>require('nodemailer')}={}){
 return async(req,res)=>{
  res.setHeader('Cache-Control','no-store');if(req.method!=='POST')return res.status(405).json({error:'method'});
  if(!authorized(req,env.GD_BUSINESS_INVITE_MAIL_CRON_SECRET))return res.status(401).json({error:'unauthorized'});
  const qa=qaConfig(env);if(!qa||req.headers.host!==qa.host||!env.GD_BOOKING_MAIL_SMTP_USER||!env.GD_BOOKING_MAIL_SMTP_PASSWORD)return res.status(503).json({error:'qa_disabled'});
  let transport;
  try{
   transport=loadMailer().createTransport({host:'smtp.mail.me.com',port:587,secure:false,requireTLS:true,auth:{user:env.GD_BOOKING_MAIL_SMTP_USER,pass:env.GD_BOOKING_MAIL_SMTP_PASSWORD},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:15000,tls:{minVersion:'TLSv1.2'},disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false});
   const rpc=async(name,body)=>{const r=await fetchImpl(qa.db+'/rest/v1/rpc/'+name,{method:'POST',headers:{...qa.headers,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('RPC failed');return r.json()};
   return res.status(200).json(await processOne({rpc,allowed:qa.allowed,send:mail=>transport.sendMail({...mail,from:{name:'GoodDiner',address:'info@gooddiner.it'},envelope:{from:'info@gooddiner.it',to:[mail.to]}})}));
  }catch{return res.status(503).json({error:'worker_failure'})}finally{try{transport?.close()}catch{}}
 };
}
module.exports={makeHandler,processOne,renderMail,qaConfig};
