// QA ONLY. One authorized GitHub push, one lease, two synthetic users.
import { createRemoteJWKSet,jwtVerify } from 'npm:jose@6.1.3';
import { createClient } from 'npm:@supabase/supabase-js@2.119.1';
const PROJECT='https://mjyrzssdsxojbbahaome.supabase.co';
const ISSUER='https://token.actions.githubusercontent.com';
const AUDIENCE='urn:gooddiner-qa-browser-dec21';
const REF='refs/heads/qa/hosted-mobile-dec21';
const WORKFLOW='andru1607/BuonTavolo/.github/workflows/qa-hosted-browser.yml@'+REF;
const jwks=createRemoteJWKSet(new URL(ISSUER+'/.well-known/jwks'),{timeoutDuration:5000,cooldownDuration:30000});
const identities=[
 {role:'customer',id:'94a2afca-bcc1-4e6a-ace5-d23f20b22ace',email:'customer-a@gooddiner-qa.invalid'},
 {role:'merchant',id:'0a2eb7d7-dc33-46cf-872c-625ee563a31e',email:'merchant-a@gooddiner-qa.invalid'}
];
const json=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
Deno.serve(async(req)=>{
 if(req.method!=='POST'||Deno.env.get('SUPABASE_URL')!==PROJECT)return json(404,{error:'not available'});
 const token=req.headers.get('x-gd-qa-oidc')||'';
 if(!token||token.length>12000)return json(401,{error:'unauthorized'});
 let claims;
 try{
  ({payload:claims}=await jwtVerify(token,jwks,{issuer:ISSUER,audience:AUDIENCE,algorithms:['RS256'],maxTokenAge:'5m',clockTolerance:5}));
 }catch{return json(401,{error:'unauthorized'});}
 if(claims.repository_id!=='1462567900'||claims.repository!=='andru1607/BuonTavolo'||claims.ref!==REF||claims.workflow_ref!==WORKFLOW||claims.event_name!=='push'||String(claims.run_attempt)!=='1'||typeof claims.sha!=='string'||!/^[a-f0-9]{40}$/.test(claims.sha)||claims.workflow_sha!==claims.sha||!/^[0-9]+$/.test(String(claims.run_id)))return json(403,{error:'forbidden'});
 try{
  const secretMap=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}');
  const secret=secretMap.default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(typeof secret!=='string'||!secret)return json(503,{error:'unavailable'});
  const admin=createClient(PROJECT,secret,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const lease=await admin.rpc('gd_qa_claim_browser_lease',{p_sha:claims.sha,p_run_id:String(claims.run_id)});
  if(lease.error||lease.data!==true)return json(409,{error:'lease unavailable'});
  const credentials=[];
  for(const entry of identities){
   const existing=await admin.auth.admin.getUserById(entry.id);
   if(existing.error||existing.data.user?.email!==entry.email||existing.data.user?.is_anonymous!==false)return json(409,{error:'fixture mismatch'});
   const password=Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('')+'aA1!';
   const changed=await admin.auth.admin.updateUserById(entry.id,{password,email_confirm:true});
   if(changed.error||changed.data.user?.id!==entry.id)return json(502,{error:'fixture provisioning failed'});
   credentials.push({role:entry.role,email:entry.email,password});
  }
  return json(200,{credentials});
 }catch{return json(503,{error:'unavailable'});}
});