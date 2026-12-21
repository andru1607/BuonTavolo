// Safe deployment probe. Never creates an account or submits a valid challenge.
// The intentionally invalid provider call is opt-in and does NOT prove a valid secret.
export const signupProofOrigin='https://www.gooddiner.it';
const endpoint='https://ixczkhmvbjszgmlqznlk.supabase.co/functions/v1/gooddiner-signup-proof';
export async function probeSignupProof({fetcher=fetch,publishableKey,checkProvider=false}={}){
 if(typeof publishableKey!=='string'||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey))throw Error('Missing public API key for signup probe');
 const run=async(label,method,origin,expected,payload)=>{
  const headers={Origin:origin,apikey:publishableKey};
  if(method==='OPTIONS'){headers['Access-Control-Request-Method']='POST';headers['Access-Control-Request-Headers']='apikey,content-type';}
  if(payload!==undefined)headers['Content-Type']='application/json';
  const res=await fetcher(endpoint,{method,headers,body:payload===undefined?undefined:JSON.stringify(payload),redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(res.status!==expected)throw Error(label+' returned HTTP '+res.status+'; expected '+expected);
  const allow=res.headers.get('access-control-allow-origin');
  if(origin===signupProofOrigin&&allow!==signupProofOrigin)throw Error(label+' canonical CORS mismatch');
  if(origin!==signupProofOrigin&&allow!==null)throw Error(label+' unexpectedly allowed other origin');
  if(method==='OPTIONS'){
   if(!/\bPOST\b/i.test(res.headers.get('access-control-allow-methods')||'')||!/\bapikey\b/i.test(res.headers.get('access-control-allow-headers')||'')||!/\bcontent-type\b/i.test(res.headers.get('access-control-allow-headers')||''))throw Error('Incomplete CORS preflight');
  }else{
   if(!/\bno-store\b/i.test(res.headers.get('cache-control')||''))throw Error(label+' missing no-store');
   const body=await res.json().catch(()=>null);
   if(!body||typeof body.error!=='string'||Object.hasOwn(body,'receipt'))throw Error(label+' unexpected response contract');
  }
  return label;
 };
 const checks=[];
 checks.push(await run('canonical preflight','OPTIONS',signupProofOrigin,204));
 checks.push(await run('unapproved origin','POST','https://invalid.example',403,{}));
 checks.push(await run('unsupported method','GET',signupProofOrigin,405));
 checks.push(await run('malformed signup payload','POST',signupProofOrigin,400,{}));
 if(checkProvider)checks.push(await run('intentionally invalid provider challenge','POST',signupProofOrigin,403,{email:'signup-probe@example.test',captcha_token:'invalid-gooddiner-release-probe'}));
 return {checks,positiveChallengeVerified:false,databaseEnforcementVerified:false};
}
