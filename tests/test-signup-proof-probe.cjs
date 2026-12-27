'use strict';
const assert=require('node:assert/strict');
(async()=>{
 const {probeSignupProof,signupProofOrigin}=await import('../scripts/signup-proof-probe.mjs');
 const calls=[];
 const fixture=async(url,opts)=>{
  assert.equal(url,'https://ixczkhmvbjszgmlqznlk.supabase.co/functions/v1/gooddiner-signup-proof');
  assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');assert.equal(opts.headers.apikey,'sb_publishable_fixture_only');
  calls.push(opts);
  const approved=opts.headers.Origin===signupProofOrigin;
  const h={'Cache-Control':'no-store'};
  if(approved)h['Access-Control-Allow-Origin']=signupProofOrigin;
  if(opts.method==='OPTIONS')return new Response(null,{status:204,headers:{...h,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'apikey, content-type'}});
  const status=!approved?403:opts.method==='GET'?405:JSON.parse(opts.body).captcha_token?403:400;
  return new Response(JSON.stringify({error:'fixture rejection'}),{status,headers:h});
 };
 const options={publishableKey:'sb_publishable_fixture_only',fetcher:fixture};
 let result=await probeSignupProof(options);assert.equal(calls.length,4);assert.equal(result.positiveChallengeVerified,false);assert.equal(result.databaseEnforcementVerified,false);
 calls.length=0;result=await probeSignupProof({...options,checkProvider:true});assert.equal(calls.length,5);assert.equal(JSON.parse(calls.at(-1).body).captcha_token,'invalid-gooddiner-release-probe');
 for(const opts of [{publishableKey:'not-publishable'},{fetcher:async()=>new Response('{}',{status:200})},{fetcher:async()=>new Response(null,{status:204})}]){
  await assert.rejects(()=>probeSignupProof({...options,...opts}));
 }
 const noStore=async(url,opts)=>{const r=await fixture(url,opts);if(opts.method==='OPTIONS')return r;const headers=new Headers(r.headers);headers.delete('cache-control');return new Response(await r.text(),{status:r.status,headers});};
 await assert.rejects(()=>probeSignupProof({...options,fetcher:noStore}),/no-store/);
 console.log('PASS: canonical negative release probe, opt-in invalid provider challenge, and no positive or database claim');
})().catch(e=>{console.error(e);process.exitCode=1;});
