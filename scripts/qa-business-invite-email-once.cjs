'use strict';
// Deliberate one-shot QA build job. No HTTP send endpoint; no production path.
// Uses the same mail rendering, claim/ack contract and SMTP transport as the candidate.
const {processOne}=require('../workers/business-invite/qa-mail.cjs');
const QA_REF='mjyrzssdsxojbbahaome',QA_PROJECT='prj_Em2AcB5QM9DLRHbcI8c8hVf0WVzS';
function settings(env,expected){
 if(!/^[a-f0-9-]{36}$/.test(expected||'')||env.GD_BUSINESS_INVITE_MAIL_QA_ONCE!==expected||env.VERCEL_ENV!=='preview'||env.VERCEL_PROJECT_ID!==QA_PROJECT||!/^gooddiner(?:-qa)?-[a-z0-9][a-z0-9-]*-alexs-projects-6caacd12\.vercel\.app$/.test(env.VERCEL_URL||'')||env.GD_BOOKING_MAIL_QA_DB_URL!=='https://'+QA_REF+'.supabase.co')return null;
 const allowed=new Set(String(env.GD_BOOKING_MAIL_QA_RECIPIENTS||'').split(',').map(x=>x.trim().toLowerCase()).filter(x=>/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(x)));
 let headers;const key=env.GD_BOOKING_MAIL_QA_DB_KEY||'';
 if(/^sb_secret_[A-Za-z0-9_-]+$/.test(key))headers={apikey:key};
 else try{const p=key.split('.');const claims=JSON.parse(Buffer.from(p[1],'base64url').toString('utf8'));if(p.length===3&&claims.role==='service_role'&&claims.ref===QA_REF)headers={apikey:key,Authorization:'Bearer '+key}}catch{}
 if(!headers||!allowed.size||allowed.size>5||!env.GD_BOOKING_MAIL_SMTP_USER||!env.GD_BOOKING_MAIL_SMTP_PASSWORD)return null;
 return {headers,allowed,db:env.GD_BOOKING_MAIL_QA_DB_URL};
}
async function run(expected,{env=process.env,fetchImpl=globalThis.fetch,loadMailer=()=>require('nodemailer')}={}){
 const qa=settings(env,expected);if(!qa)return 'blocked';
 let transport;
 try{
  transport=loadMailer().createTransport({host:'smtp.mail.me.com',port:587,secure:false,requireTLS:true,auth:{user:env.GD_BOOKING_MAIL_SMTP_USER,pass:env.GD_BOOKING_MAIL_SMTP_PASSWORD},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:15000,tls:{minVersion:'TLSv1.2'},disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false});
  const rpc=async(name,body)=>{
   const claim=name==='gooddiner_business_invite_claim';
   const r=await fetchImpl(qa.db+'/rest/v1/rpc/'+(claim?'gooddiner_business_invite_qa_once':name),{method:'POST',headers:{...qa.headers,'Content-Type':'application/json'},body:JSON.stringify(claim?{p_expected_id:expected}:body),redirect:'error',signal:AbortSignal.timeout(8000)});
   if(!r.ok)throw Error('qa_rpc_failed');const j=await r.json();if(claim&&(j?.id!==expected||j?.kind!=='invite'))throw Error('qa_fixture_mismatch');return j;
  };
  const out=await processOne({rpc,allowed:qa.allowed,send:mail=>transport.sendMail({...mail,from:{name:'GoodDiner',address:'info@gooddiner.it'},envelope:{from:'info@gooddiner.it',to:[mail.to]}})});
  return out.result;
 }catch{return 'worker_failure';}finally{try{transport?.close()}catch{}}
}
module.exports={run,settings};
if(require.main===module)run(process.argv[2]).then(status=>{console.log('GOODDINER_QA_INVITE_MAIL_ONCE '+status);if(status!=='accepted')process.exitCode=1;}).catch(()=>{console.log('GOODDINER_QA_INVITE_MAIL_ONCE worker_failure');process.exitCode=1});
