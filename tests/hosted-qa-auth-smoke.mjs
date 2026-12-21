// Hosted QA Auth contract. Credentials are provided only by a protected runner.
import assert from 'node:assert/strict';
const results=[];
const pass=(name)=>results.push(name);
const fixture=JSON.parse(process.env.GD_QA_AUTH_FIXTURE||'{}');
const allowed=process.env.GD_QA_ALLOWED_ORIGIN;
const base=fixture.url;
const key=fixture.key;
const users=fixture.users;
const alias=process.env.GD_QA_PRIVATE_ALIAS;
const safeOrigin=(v)=>{try {const u=new URL(v);return u.protocol==='https:'&&u.origin===v&&/^[a-z0-9]+\.supabase\.co$/.test(u.hostname)}catch{return false}};
assert(safeOrigin(base)&&base===allowed,'QA_ORIGIN_REQUIRED');
assert(typeof key==='string'&&key.startsWith('sb_publishable_'),'QA_PUBLISHABLE_REQUIRED');
assert(Array.isArray(users)&&users.length===2&&users.every(u=>/^(customer-a|merchant-a)@gooddiner-qa\.invalid$/.test(u.email)&&typeof u.password==='string'&&u.password.length>=32),'QA_FIXTURE_REQUIRED');
assert(new Set(users.map(u=>u.email)).size===2,'QA_FIXTURE_DISTINCT_REQUIRED');
assert(alias==='https://gooddiner-qa.vercel.app','QA_ALIAS_REQUIRED');
const request=async(path,{method='GET',token,body}={})=>{
 assert(path.startsWith('/')&&!path.startsWith('//'),'QA_PATH_REQUIRED');
 const response=await fetch(base+path,{method,headers:{apikey:key,...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(15000)});
 let json=null;try{json=await response.json()}catch{}
 return {status:response.status,ok:response.ok,json};
};
const sessions=[];
const signIn=async(u)=>{
 const r=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email:u.email,password:u.password}});
 assert(r.ok&&r.json?.access_token&&r.json?.refresh_token&&r.json?.user?.email===u.email,'QA_LOGIN_FAILED_'+r.status);
 const s={id:r.json.user.id,token:r.json.access_token,refresh:r.json.refresh_token,email:u.email};sessions.push(s);return s;
};
async function run(){
 const locked=await fetch(alias,{redirect:'manual',signal:AbortSignal.timeout(15000)});
 assert([401,403,302,303,307,308].includes(locked.status),'QA_PRIVATE_ALIAS_NOT_PROTECTED_'+locked.status);pass('preview_requires_authentication');
 const anon=await request('/rest/v1/profiles?select=id&limit=1');
 assert([401,403].includes(anon.status)||(anon.ok&&Array.isArray(anon.json)&&anon.json.length===0),'QA_ANON_PROFILE_LEAK');pass('anonymous_profile_isolation');
 const customer=await signIn(users.find(u=>u.email.startsWith('customer-a@')));pass('customer_password_login');
 const merchant=await signIn(users.find(u=>u.email.startsWith('merchant-a@')));pass('merchant_password_login');
 assert(customer.id!==merchant.id,'QA_IDENTITIES_NOT_DISTINCT');
 for(const s of [customer,merchant]){
  const who=await request('/auth/v1/user',{token:s.token});
  assert(who.ok&&who.json?.id===s.id&&who.json?.email===s.email,'QA_USER_SESSION_MISMATCH');
  const profile=await request('/rest/v1/profiles?select=id,role',{token:s.token});
  assert(profile.ok&&Array.isArray(profile.json)&&profile.json.length===1&&profile.json[0].id===s.id,'QA_OWN_PROFILE_FAILED');
 }
 pass('auth_user_and_profile_sessions');
 const forbidden=await request('/rest/v1/profiles?select=id&id=eq.'+encodeURIComponent(merchant.id),{token:customer.token});
 assert(forbidden.ok&&Array.isArray(forbidden.json)&&forbidden.json.length===0,'QA_OTHER_PROFILE_LEAK');pass('cross_account_profile_denied');
 const wallet=await request('/rest/v1/rpc/get_my_dinerpass_counts',{method:'POST',token:customer.token,body:{}});
 assert(wallet.ok&&Array.isArray(wallet.json)&&wallet.json.length===1,'QA_DINERPASS_RPC_FAILED');pass('customer_dinerpass_rpc');
 const venue=await request('/rest/v1/restaurants?select=id,owner_id&owner_id=eq.'+encodeURIComponent(merchant.id),{token:merchant.token});
 assert(venue.ok&&Array.isArray(venue.json)&&venue.json.length===1&&venue.json[0].owner_id===merchant.id,'QA_MERCHANT_VENUE_MISSING');
 const payload={p_action:'settings_get',p_payload:{restaurant_id:venue.json[0].id}};
 const settings=await request('/rest/v1/rpc/gooddiner_bookings',{method:'POST',token:merchant.token,body:payload});
 assert(settings.ok&&typeof settings.json?.enabled==='boolean','QA_MERCHANT_RPC_FAILED');pass('merchant_booking_settings_rpc');
 const wrong=await request('/rest/v1/rpc/gooddiner_bookings',{method:'POST',token:customer.token,body:payload});
 assert(!wrong.ok&&wrong.json?.message==='ACCESSO_BUSINESS_NON_ATTIVO','QA_CUSTOMER_MERCHANT_RPC_NOT_DENIED');pass('customer_merchant_action_denied');
 const refresh=await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:customer.refresh}});
 assert(refresh.ok&&refresh.json?.access_token&&refresh.json?.user?.id===customer.id,'QA_REFRESH_FAILED');
 customer.token=refresh.json.access_token;customer.refresh=refresh.json.refresh_token;pass('customer_session_refresh');
}
let failure=null;
try{await run()}catch(e){failure=typeof e?.message==='string'&&/^QA_[A-Z0-9_]+$/.test(e.message)?e.message:'QA_TEST_FAILURE'}
finally{
 let clean=true;
 for(const s of sessions){try{const r=await request('/auth/v1/logout?scope=local',{method:'POST',token:s.token});clean=clean&&r.ok}catch{clean=false}}
 if(clean&&sessions.length===2)pass('sessions_logged_out');else if(!failure)failure='QA_LOGOUT_FAILED';
}
console.log('QA_AUTH_RESULT '+JSON.stringify({passed:results,failed:failure}));
if(failure)process.exitCode=1;
