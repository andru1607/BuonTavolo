// Live, public read-only smoke check. Run after setting GOODDINER_BASE_URL.
// NO signup, database writes, valid tokens or test users. Uses Node.js built-in fetch.
import {probeSignupProof,signupProofOrigin} from './signup-proof-probe.mjs';
const raw=process.env.GOODDINER_BASE_URL;
if(!raw){
  console.error('GOODDINER_BASE_URL not configured. Live deployment was NOT tested.');
  process.exit(2);
}
let origin;
try{
  const url=new URL(raw);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/'){
    throw Error('Expected a public https origin without credentials or query');
  }
  origin=url.origin;
}catch(err){console.error('Invalid GOODDINER_BASE_URL: '+err.message);process.exit(2);}
const project='ixczkhmvbjszgmlqznlk';
const shouldBeOpen=process.env.GOODDINER_EXPECT_REGISTRATION_OPEN==='true';
// Explicitly check the currently approved free pilot; never infer commercial readiness.
const expectPilot=process.env.GOODDINER_EXPECT_INVITE_PILOT==='true';
const expectSignupProof=process.env.GOODDINER_EXPECT_SIGNUP_PROOF==='true';
if(expectSignupProof&&(!shouldBeOpen||origin!==signupProofOrigin)){console.error('Signup proof smoke requires approved registration and canonical HTTPS origin.');process.exit(2);}
if(expectPilot&&(!shouldBeOpen||origin!=='https://www.gooddiner.it')){console.error('Pilot check requires the canonical HTTPS origin and explicit signup expectation.');process.exit(2);}
async function check(path,expected){
  const url=origin+path;
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),12000);
  try{
    const res=await fetch(url,{redirect:'follow',signal:controller.signal,headers:{'Accept':'text/html,application/javascript,application/json'}});
    if(!res.ok)throw Error('HTTP '+res.status+' '+res.statusText);
    const final=new URL(res.url);
    if(final.origin!==origin)throw Error('unexpected cross-origin redirect to '+final.origin);
    if(path==='/'){
      const csp=res.headers.get('content-security-policy')||'';
      const hsts=res.headers.get('strict-transport-security')||'';
      const perms=res.headers.get('permissions-policy')||'';
      const robots=res.headers.get('x-robots-tag')||'';
      if(res.headers.get('x-content-type-options')!=='nosniff')throw Error('nosniff header missing');
      if(res.headers.get('x-frame-options')!=='DENY')throw Error('frame protection missing');
      if(!csp.includes("script-src 'self'")||!csp.includes("object-src 'none'")||
         !csp.includes('https://challenges.cloudflare.com')||
         !csp.includes('https://ixczkhmvbjszgmlqznlk.supabase.co'))
        throw Error('official Content-Security-Policy missing or incomplete');
      if(!hsts.includes('max-age='))throw Error('HTTPS transport protection missing');
      if(!perms.includes('camera=(self)'))throw Error('camera permissions policy missing');
      if(expectPilot&&!perms.includes('payment=()'))throw Error('pilot payment permissions policy differs');
      if((!shouldBeOpen||expectPilot)&&!robots.includes('noindex'))throw Error('prelaunch search-engine block missing');
    }
    const body=await res.text();
    if(!body.includes(expected))throw Error('content signature missing');
    console.log('PASS '+path+' HTTP '+res.status+' '+res.headers.get('content-type'));
    return body;
  } finally{clearTimeout(timeout);}
}
try{
  const html=await check('/','GoodDiner');
  if(!html.includes('href="/design-v2.css"'))throw Error('new GoodDiner design CSS is not deployed');
  if(!html.includes('src="/official.js"')||!html.includes('src="/turnstile.js"')){
    throw Error('Main page does not load verified GoodDiner official client');
  }
  if((!shouldBeOpen||expectPilot)&&!html.includes('noindex,nofollow'))throw Error('prelaunch meta noindex missing');
  const script=await check('/official.js',"issue_guest_qr");
  if(!script.includes('registrationEnabled'))throw Error('Release gating not deployed');
  const deployedConfig=await check('/config.js',project);
  if(!new RegExp('registrationEnabled:\\s*'+String(shouldBeOpen)).test(deployedConfig))
    throw Error('deployed signup gate differs from approved release mode');
  // Invite mode covers merchants; it does not prove anti-abuse protection for customer signup.
  const invitationMode=/registrationMode:\s*["']invite["']/.test(deployedConfig);
  if(shouldBeOpen&&!invitationMode&&!/turnstileSiteKey:\s*["'][^"']{8,}["']/.test(deployedConfig))
    throw Error('public signup opened without a public Turnstile site key');
  if(shouldBeOpen&&invitationMode&&!script.includes('gd_invite_purpose'))
    throw Error('invite-only UI enabled without invitation token forwarding');
  if(expectSignupProof){
    if(!/\\bsignupCaptchaRequired:\\s*true\\b/.test(deployedConfig)||!/turnstileSiteKey:\\s*["'][^"']{8,}["']/.test(deployedConfig)||!script.includes('gd_signup_receipt:receipt')||!script.includes('/functions/v1/gooddiner-signup-proof'))throw Error('Signup-only proof client not deployed');
    const publicKey=deployedConfig.match(/supabasePublishableKey:\\s*["'](sb_publishable_[A-Za-z0-9_-]+)["']/)?.[1];
    const probe=await probeSignupProof({publishableKey:publicKey,checkProvider:process.env.GOODDINER_PROBE_INVALID_PROVIDER==='true'});
    console.log('PASS signup proof negative endpoint checks: '+probe.checks.join(', '));
    console.warn('LIMIT: negative endpoint probe does not establish positive Siteverify, correct secret or database enforcement. Run the separate private SQL gate.');
  }
  if(!deployedConfig.includes('personalReviewsEnabled: true'))
    throw Error('authorized private review feature not enabled');
  if(expectPilot){
    if(!invitationMode)throw Error('merchant invite mode is not active');
    for(const flag of ['structuredReviewsEnabled','factualNoShowEnabled','mfaSetupEnabled','reputationSharingEnabled','bookingReputationEnabled','rewardsEnabled','businessLeadIntakeEnabled']){
      if(!new RegExp('\\b'+flag+':\\s*false\\b').test(deployedConfig))throw Error('pilot gate differs: '+flag);
    }
    if(!script.includes('gd-booking-ticket')||!script.includes('gd-notice-inbox')||!script.includes('gd-collection-library'))throw Error('current restyling not visible in deployed source');
    const sw=await check('/sw.js','gooddiner-real-v');
    if(!sw.includes('LIVE_SHELL')||!sw.includes("cache:'no-store'")||!sw.includes("req.headers.has('Authorization')"))throw Error('public shell cache safety missing');
    await check('/scopri.html','https://www.gooddiner.it/scopri.html');
    await check('/robots.txt','https://www.gooddiner.it/sitemap.xml');
    await check('/sitemap.xml','https://www.gooddiner.it/scopri.html');
    if(!/turnstileSiteKey:\s*["'][^"']{8,}["']/.test(deployedConfig))console.warn('PILOT LIMIT: public client CAPTCHA key absent; independently verify server signup abuse controls before a public campaign.');
    if(!/\bsignupCaptchaRequired:\s*true\b/.test(deployedConfig))console.warn('PILOT LIMIT: signup proof enforcement has not been enabled; do not infer anti-bot protection from a public site key.');
    console.log('PASS published free-pilot configuration (not a backend or legal approval)');
  }
  const expectedLeadIntake=process.env.GOODDINER_EXPECT_LEADS_OPEN==='true';
  if(!new RegExp('businessLeadIntakeEnabled:\\s*'+String(expectedLeadIntake)).test(deployedConfig))
    throw Error('business lead intake differs from approved release mode');
  await check('/business.html','BUSINESS PILOTA');
  await check('/business.js','businessLeadIntakeEnabled');
  await check('/business.css','business-hero');
  await check('/design-v2.css','gooddiner-app .mobile-nav');
  await check('/demo-design-v2.css','v73-app .sidebar');
  await check('/turnstile.js','GoodDinerCaptcha');
  await check('/client-export.js','GoodDinerDataExport');
  await check('/manifest.webmanifest','GoodDiner');
  console.log('PASS LIVE READ-ONLY SMOKE '+origin);
}catch(err){
  console.error('FAIL LIVE SMOKE '+origin+': '+err.message);
  process.exitCode=1;
}
