'use strict';
// Candidate-only audit. No real account, analytics, live site requests or backend writes.
const {chromium,webkit,devices}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const origin='https://127.0.0.1:8768',path='/scopri.html';
const profiles=[
 ['iphone-320',webkit,{...devices['iPhone 13'],viewport:{width:320,height:568},screen:{width:320,height:568}}],
 ['iphone-390',webkit,devices['iPhone 13']],
 ['android-360',chromium,{...devices['Pixel 7'],viewport:{width:360,height:800},screen:{width:360,height:800}}],
 ['desktop-1440',chromium,{viewport:{width:1440,height:900}}]
];
async function audit(){
 fs.mkdirSync('mobile-audit',{recursive:true});const reports=[];
 for(const [name,engine,profile] of profiles){
  const browser=await engine.launch({headless:true});
  try{
   const ctx=await browser.newContext({...profile,serviceWorkers:'block',ignoreHTTPSErrors:true,reducedMotion:'no-preference'});
   const sdk='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm';
   
   await ctx.route('**/*',route=>{
    const req=route.request(),url=req.url();
    if(url.startsWith(origin+'/')&&['GET','HEAD'].includes(req.method()))return route.continue();
    if(url===sdk)return route.fulfill({status:200,contentType:'application/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:'export function createClient(){return {auth:{onAuthStateChange(){return {data:{subscription:{unsubscribe(){}}}}},async getUser(){return {data:{user:null},error:null}}}}}'});
    if(url==='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit')return route.fulfill({status:200,contentType:'application/javascript',body:'window.turnstile={render(el){el.textContent="Verifica simulata";return "fixture"},remove(){},reset(){}};'});
    return route.abort();
   });
   const page=await ctx.newPage(),errors=[],diagnostics=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')diagnostics.push(m.text().slice(0,200))});page.on('requestfailed',r=>{if(r.url().startsWith(origin+'/'))diagnostics.push(r.url()+' '+r.failure()?.errorText)});
   const goto=()=>page.goto(origin+path,{waitUntil:'load'});
   await goto();try{await page.waitForFunction(()=>document.documentElement.classList.contains('motion-ready'),{},{timeout:10000});}catch(e){console.error('SIGNATURE_BOOT_FAILURE',name,JSON.stringify({errors,diagnostics,url:page.url()}));throw e;}
   await page.waitForTimeout(1400);
   const report=await page.evaluate(()=>{
    const c=document.querySelector('.signature-register').getBoundingClientRect(),nav=document.querySelector('.nav').getBoundingClientRect(),root=document.documentElement;
    const h=document.querySelector('h1'),head=h.getBoundingClientRect();
    const rgb=s=>s.match(/[0-9.]+/g).slice(0,3).map(Number);
    const lum=a=>a.map(x=>x/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
    const background=lum([214,188,235]);
    const contrasts=[...document.querySelectorAll('.signature-hero h1 span,.signature-hero h1 strong,.signature-desc,.signature-reassurance')].map(e=>{const f=lum(rgb(getComputedStyle(e).color));return (Math.max(f,background)+.05)/(Math.min(f,background)+.05)});
    return {width:root.clientWidth,scrollWidth:root.scrollWidth,height:innerHeight,ctaTop:c.top,ctaBottom:c.bottom,ctaHeight:c.height,ctaLeft:c.left,ctaRight:c.right,navBottom:nav.bottom,headline:h.textContent,headlineFits:head.left>=-1&&head.right<=root.clientWidth+1,contrasts,logoParts:document.querySelectorAll('.signature-mark path').length};
   });
   assert.ok(report.scrollWidth<=report.width+2,name+' horizontal overflow');
   assert.ok(report.ctaBottom<=report.height+1&&report.ctaTop>=report.navBottom,name+' CTA outside first viewport '+JSON.stringify(report));
   assert.ok(report.ctaHeight>=44&&report.ctaLeft>=0&&report.ctaRight<=report.width+1,name+' CTA target');
   assert.ok(report.headlineFits);assert.equal(report.headline,'Il rispettoè reciproco.');assert.equal(report.logoParts,3);
   assert.ok(report.contrasts.every(x=>x>=4.5),name+' insufficient contrast '+JSON.stringify(report.contrasts));
   await page.screenshot({path:'mobile-audit/'+name+'-signature-opening.png',animations:'disabled'});
   async function scroll(section,p){await page.evaluate(({section,p})=>{const e=document.querySelector(section),nav=document.querySelector('.nav').offsetHeight;window.scrollTo({top:scrollY+e.getBoundingClientRect().top-nav+Math.max(0,e.offsetHeight-(innerHeight-nav))*p,behavior:'instant'})},{section,p});await page.waitForTimeout(450);}
   await scroll('.app',.12);await page.waitForFunction(()=>document.querySelector('.device').dataset.scene==='0');
   const start=await page.locator('.device').evaluate(e=>getComputedStyle(e).transform);
   await scroll('.app',.5);await page.waitForFunction(()=>document.querySelector('.device').dataset.scene==='1');
   assert.notEqual(await page.locator('.device').evaluate(e=>getComputedStyle(e).transform),start,name+' phone transform');
   await page.waitForTimeout(750);assert.ok(await page.locator('.reserve').evaluate(e=>Number(getComputedStyle(e).opacity)>.95));
   await page.screenshot({path:'mobile-audit/'+name+'-signature-booking.png',animations:'disabled'});
   await scroll('.app',.87);await page.waitForFunction(()=>document.querySelector('.device').dataset.scene==='2');
   await page.waitForTimeout(750);assert.ok(await page.locator('.done').evaluate(e=>Number(getComputedStyle(e).opacity)>.95));
   await scroll('.pass',.12);const passStart=await page.locator('.pass-card').evaluate(e=>getComputedStyle(e).transform);
   await scroll('.pass',.94);assert.notEqual(await page.locator('.pass-card').evaluate(e=>getComputedStyle(e).transform),passStart);
   assert.ok(await page.locator('.visit').evaluate(e=>Number(getComputedStyle(e).opacity)>.95));
   await page.screenshot({path:'mobile-audit/'+name+'-signature-pass.png',animations:'disabled'});
   await page.locator('.motion-control').click();assert.equal(await page.locator('.motion-control').getAttribute('aria-pressed'),'true');
   await page.locator('.tabs button').nth(1).click();assert.equal(await page.locator('.device').getAttribute('data-scene'),'1');
   await page.locator('.motion-control').click();assert.equal(await page.locator('.motion-control').getAttribute('aria-pressed'),'false');
   const faq=page.locator('.faq details').nth(1);await faq.locator('summary').click();assert.ok(await faq.locator('p').isVisible());
   await page.emulateMedia({reducedMotion:'reduce'});await goto();assert.ok(await page.locator('html').evaluate(e=>e.classList.contains('motion-off')));
   assert.equal(await page.locator('.mark-g').evaluate(e=>getComputedStyle(e).animationName),'none');
   await page.locator('.tabs button').nth(2).click();assert.equal(await page.locator('.device').getAttribute('data-scene'),'2');
   await goto();assert.equal(await page.locator('.signature-register').getAttribute('href'),'/');await page.locator('.signature-register').click();
   await page.locator('.gd-entry [data-action="signup"]').waitFor({state:'visible',timeout:10000});
   assert.equal(new URL(page.url()).origin+new URL(page.url()).pathname,origin+'/');
   await page.locator('.gd-entry [data-action="signup"]').click();
   await page.locator('.gd-auth-choice-client').click();
   await page.locator('#signup-customer-form').waitFor({state:'visible',timeout:10000});
   assert.deepEqual(errors,[],name+' page errors');
   reports.push({name,...report,sceneChanges:true,passMotion:true,manualMotion:true,reducedMotion:true,signupFormReached:true,fixtureOnly:true});
   await ctx.close();
  }finally{await browser.close()}
 }
 fs.writeFileSync('mobile-audit/signature-report.json',JSON.stringify(reports,null,2));
 console.log('SIGNATURE_BROWSER_SUMMARY '+JSON.stringify({profiles:reports.length,failures:0,fixtureOnly:true,signupFormReached:true}));
}
audit().catch(e=>{console.error(e);process.exitCode=1});
