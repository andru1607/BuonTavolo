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
 // Exercise the exact production smoke guard and key extraction against local fixtures.
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const smokeSource=fs.readFileSync(path.join(__dirname,'..','scripts','live-smoke.mjs'),'utf8');
 const guard=smokeSource.split('\n').find(line=>line.includes("throw Error('Signup-only proof client not deployed')"));
 const keyLine=smokeSource.split('\n').find(line=>line.includes('const publicKey=deployedConfig.match'));
 assert.ok(guard&&keyLine,'signup release smoke checks missing');
 const config='signupCaptchaRequired: true, turnstileSiteKey: "fixture-site-key", supabasePublishableKey: "sb_publishable_fixture_only"';
 const script='gd_signup_receipt:receipt /functions/v1/gooddiner-signup-proof';
 const run=(deployedConfig,source=script)=>vm.runInNewContext(guard+'\n'+keyLine+'\npublicKey',{deployedConfig,script:source});
 assert.equal(run(config),'sb_publishable_fixture_only');
 assert.equal(run(config.replace('Required: true','Required:   true')),'sb_publishable_fixture_only');
 assert.throws(()=>run(config.replace('Required: true','Required: false')),/Signup-only proof client not deployed/);
 assert.throws(()=>run(config.replace('fixture-site-key','')),/Signup-only proof client not deployed/);
 assert.throws(()=>run(config,'gd_signup_receipt:receipt'),/Signup-only proof client not deployed/);
 assert.equal(run(config.replace('sb_publishable_fixture_only','invalid-key')),undefined);
 console.log('PASS: exact signup smoke regexes accept a valid fixture and reject disabled or incomplete clients');
 console.log('PASS: canonical negative release probe, opt-in invalid provider challenge, and no positive or database claim');
})().catch(e=>{console.error(e);process.exitCode=1;});
