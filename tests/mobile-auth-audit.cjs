'use strict';
// Browser audit against the real candidate markup and CSS. All external traffic
// is intercepted or rejected; fixture SDK never contacts Auth or creates users.
const {chromium,webkit,devices}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const origin='http://127.0.0.1:8767';
const sdk='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';
const widget='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const proof='https://ixczkhmvbjszgmlqznlk.supabase.co/functions/v1/gooddiner-signup-proof';
const fixtureSdk=`export function createClient(){return {auth:{
 onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}}},async getUser(){return {data:{user:null},error:null}},
 async signUp(payload){window.__qaSignups=(window.__qaSignups||[]);window.__qaSignups.push({email:payload.email,receipt:payload.options.data.gd_signup_receipt,purpose:payload.options.data.gd_invite_purpose});return {data:{session:null},error:null}}
}}}`;
const fixtureWidget=`(()=>{let n=0;const items=new Map();window.__qaSizes=[];
 window.turnstile={render(slot,options){const id=String(++n);window.__qaSizes.push(options.size);const b=document.createElement('button');b.type='button';b.textContent='Verifica simulata';b.className='qa-widget';b.style.width=options.size==='compact'?'150px':'100%';b.style.height=options.size==='compact'?'140px':'65px';b.addEventListener('click',()=>options.callback('fixture-token-'+id));slot.replaceChildren(b);items.set(id,{slot,b});return id;},remove(id){const x=items.get(id);if(x)x.b.remove();items.delete(id);},reset(){}};})();`;
const profiles=[
 ['iphone-se',webkit,{...devices['iPhone 13'],viewport:{width:320,height:568},screen:{width:320,height:568}}],
 ['iphone-13',webkit,{...devices['iPhone 13'],viewport:{width:390,height:844},screen:{width:390,height:844}}],
 ['android-small',chromium,{...devices['Pixel 7'],viewport:{width:360,height:800},screen:{width:360,height:800}}],
 ['android-pixel',chromium,devices['Pixel 7']]
];
const required=/signupCaptchaRequired:\s*true/.test(fs.readFileSync('config.js','utf8'));
const reports=[];
async function run(){
 fs.mkdirSync('mobile-audit',{recursive:true});
 for(const [name,engine,profile] of profiles){
  const browser=await engine.launch({headless:true});
  try{
   const ctx=await browser.newContext({...profile,serviceWorkers:'block'});
   const proofCalls=[],errors=[];
   let startupOnly=true;
   await ctx.route('**/*',async route=>{
    const req=route.request(),url=req.url();
    // Complete the startup-only document with an inert module; no pending resources.
    if(startupOnly&&url===origin+'/official.js')return route.fulfill({status:200,contentType:'application/javascript',body:'/* startup-only fixture */'});
    if(url.startsWith(origin+'/')&&['GET','HEAD'].includes(req.method()))return route.continue();
    if(url===sdk)return route.fulfill({status:200,contentType:'application/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:fixtureSdk});
    if(url===widget)return route.fulfill({status:200,contentType:'application/javascript',body:fixtureWidget});
    if(url===proof){
     const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
     if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
     if(req.method()==='POST'){
      const body=req.postDataJSON();proofCalls.push(body);
      return route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify({receipt:'a'.repeat(64)})});
     }
    }
    return route.abort();
   });
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
   const capture=async (screen,selector)=>{
    await page.locator(selector).waitFor({state:'visible',timeout:10000});
    const report=await page.locator('.gd-auth-shell').evaluate(root=>{
     const w=document.documentElement.clientWidth,el=root.getBoundingClientRect();
     const visible=[...root.querySelectorAll('button,input,summary')].filter(n=>{const r=n.getBoundingClientRect();return r.width>0&&r.height>0&&n.type!=='hidden'&&n.type!=='checkbox'&&n.type!=='radio'});
     const tiny=visible.filter(n=>n.getBoundingClientRect().height<43.5).map(n=>(n.id||n.textContent||n.name).trim().slice(0,80));
     return {viewport:w,documentWidth:document.documentElement.scrollWidth,overflow:document.documentElement.scrollWidth>w+2||el.right>w+2,heading:root.querySelector('h1,h2')?.textContent,tiny};
    });
    reports.push({name,screen,...report,errors:[...errors]});
    await page.screenshot({path:'mobile-audit/'+name+'-auth-'+screen+'.png',fullPage:true,animations:'disabled'});
    assert.ok(!report.overflow,screen+' horizontal overflow');assert.ok(report.heading,screen+' heading missing');
    assert.deepEqual(report.tiny,[],screen+' touch target too small');assert.deepEqual(errors,[]);
   };
   // First render the actual startup HTML with an inert module; next load the
   // real module normally in a new navigation. No startup pause in production.
   {
    await page.goto(origin+'/',{waitUntil:'load'});
    const boot=page.locator('#app>.boot');
    await boot.waitFor({state:'visible',timeout:10000});
    const details=await boot.evaluate(el=>{
     const items=[...el.querySelectorAll('.gd-boot-mark path'),el.querySelector('strong')];
     return {bg:getComputedStyle(el).backgroundColor,parts:items.map(x=>{const s=getComputedStyle(x);return {name:s.animationName,duration:parseFloat(s.animationDuration),delay:parseFloat(s.animationDelay),iterations:s.animationIterationCount}}),overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2};
    });
    assert.equal(details.bg,'rgb(66, 28, 57)');assert.equal(details.overflow,false);
    assert.deepEqual(details.parts.map(x=>x.name),['gd-boot-right','gd-boot-left','gd-boot-star','gd-boot-word']);
    assert.ok(details.parts.every(x=>x.iterations==='1'&&x.duration+x.delay<=1.001),'finite startup animation under one second');
    await page.waitForFunction(()=>[...document.querySelectorAll('#app>.boot .gd-boot-mark path,#app>.boot strong')].every(x=>Number(getComputedStyle(x).opacity)===1),null,{timeout:5000});
    await page.screenshot({path:'mobile-audit/'+name+'-boot-logo.png',animations:'disabled'});
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.ok(await boot.evaluate(el=>[...el.querySelectorAll('.gd-boot-mark path,strong')].every(x=>getComputedStyle(x).animationName==='none'&&getComputedStyle(x).opacity==='1')),'reduced motion static');
    console.log('PASS STARTUP_LOGO '+name+' original SVG, finite composition and reduced motion');
   }
   startupOnly=false;
   await page.emulateMedia({reducedMotion:'no-preference'});
   await page.goto(origin+'/',{waitUntil:'load'});
   await page.waitForFunction(()=>window.GD?.client?.(),{timeout:10000});
   await page.locator('.hero [data-action="signup"]').waitFor({state:'visible'});
   await page.locator('.hero [data-action="signin"]').click();
   await capture('signin','#signin-form');
   assert.equal(await page.locator('#app>.boot').count(),0,'startup removed after first real app render');
   assert.equal(await page.locator('[data-gd-captcha]').count(),0);
   await page.locator('[data-action="forgot"]:visible').first().click();
   await capture('recovery','#forgot-form');
   assert.equal(await page.locator('[data-gd-captcha]').count(),0);
   await page.locator('.gd-auth-shell [data-action="signin"]').click();
   await page.locator('.gd-auth-shell [data-action="signup"]').click();
   await capture('choice','.gd-auth-choice-client');
   await page.locator('.gd-auth-choice-client').click();
   if(required)await page.locator('.qa-widget').waitFor({state:'visible'});else assert.equal(await page.locator('[data-gd-captcha]').count(),0);
   await capture('customer','#signup-customer-form');
   const customer=page.locator('#signup-customer-form');
   await customer.locator('[name=nickname]').fill('Cliente QA');
   await customer.locator('[name=email]').fill('qa-customer@example.test');
   await customer.locator('[name=password]').fill('fixture-only-password');
   await customer.locator('[name=confirmPassword]').fill('fixture-only-password');
   await customer.locator('[name=termsAck]').check();
   await customer.locator('[name=privacyAck]').check();
   if(required){await customer.locator('[data-gd-captcha-retry]').click();
   assert.ok(await page.evaluate(()=>window.__qaSizes.length>=2),'retry remounted widget');
   await customer.locator('.qa-widget').click();}
   await customer.locator('button[type=submit]').click();
   await capture('confirm','#resend-confirm-form');
   assert.equal(await page.locator('[data-gd-captcha]').count(),0);
   if(required){assert.equal(proofCalls.length,1);assert.deepEqual(Object.keys(proofCalls[0]).sort(),['captcha_token','email']);
   assert.equal(await page.evaluate(()=>window.__qaSignups[0].receipt),'a'.repeat(64));}else{assert.equal(proofCalls.length,0);assert.equal(await page.evaluate(()=>window.__qaSignups.length),1);assert.equal(await page.evaluate(()=>Object.hasOwn(window.__qaSignups[0],'receipt')&&window.__qaSignups[0].receipt!=null),false);}
   await page.locator('.gd-auth-shell [data-action="signin"]').click();
   await page.locator('.gd-auth-shell [data-action="signup"]').click();
   await page.locator('.gd-auth-choice-merchant').click();
   if(required)await page.locator('.qa-widget').waitFor({state:'visible'});else assert.equal(await page.locator('[data-gd-captcha]').count(),0);
   await capture('merchant','#signup-merchant-form');
   const merchant=page.locator('#signup-merchant-form');
   assert.ok(await merchant.locator('[name=inviteCode]').isVisible());
   assert.equal(await page.locator('[data-gd-captcha]').count(),required?1:0);
   if(required){const fit=await page.locator('[data-gd-captcha]').evaluate(x=>({width:x.clientWidth,mode:window.__qaSizes.at(-1)}));
   assert.equal(fit.mode,fit.width<300?'compact':'flexible');}
   await ctx.close();
  }finally{await browser.close();}
 }
 assert.equal(reports.length,profiles.length*6);
 fs.writeFileSync('mobile-audit/auth-report.json',JSON.stringify(reports,null,2));
 console.log('AUTH_MOBILE_SUMMARY '+JSON.stringify({screens:reports.length,failures:0,profiles:profiles.length,fixtureOnly:true,signupProofRequired:required}));
}
run().catch(e=>{fs.mkdirSync('mobile-audit',{recursive:true});fs.writeFileSync('mobile-audit/auth-report.json',JSON.stringify(reports,null,2));console.error(e);process.exitCode=1;});
