'use strict';
const {chromium,webkit,devices}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const origin='http://127.0.0.1:8765';
(async()=>{
 const profiles=[['iphone-390',webkit,devices['iPhone 13']],['android-360',chromium,{...devices['Pixel 7'],viewport:{width:360,height:800},screen:{width:360,height:800}}],['desktop-1440',chromium,{viewport:{width:1440,height:900}}]];
 fs.mkdirSync('motion-audit',{recursive:true});const reports=[];
 for(const [name,engine,profile] of profiles){
  const browser=await engine.launch({headless:true});
  try{
   const ctx=await browser.newContext({...profile,serviceWorkers:'block',reducedMotion:'no-preference'});
   await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
   const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(origin+'/scopri-motion.html',{waitUntil:'load'});
   await page.locator('.film-stage').scrollIntoViewIfNeeded();
   await page.locator('.film-play').waitFor({state:'visible'});
   await page.waitForFunction(()=>document.querySelector('.film-play').textContent.includes('Ferma'),{},{timeout:4000});
   await page.waitForFunction(()=>document.querySelector('.film-stage').dataset.film==='1',{},{timeout:5000});
   await page.waitForTimeout(1200);
   const one=await page.locator('.film-phone').evaluate(e=>getComputedStyle(e).transform);
   const visibleOne=await page.locator('.film-book').evaluate(e=>Number(getComputedStyle(e).opacity));
   assert.ok(visibleOne>.95,name+' booking visible');
   await page.screenshot({path:'motion-audit/'+name+'-booking.png'});
   await page.waitForFunction(()=>document.querySelector('.film-stage').dataset.film==='2',{},{timeout:5000});
   await page.waitForTimeout(1200);
   const two=await page.locator('.film-phone').evaluate(e=>getComputedStyle(e).transform);
   assert.notEqual(one,two,name+' computed transform changes');
   assert.ok(await page.locator('.film-done').evaluate(e=>Number(getComputedStyle(e).opacity)>.95));
   await page.screenshot({path:'motion-audit/'+name+'-confirmation.png'});
   await page.waitForFunction(()=>document.querySelector('.film-stage').dataset.film==='3',{},{timeout:5000});
   await page.waitForTimeout(1000);
   assert.ok(await page.locator('.film-pass').evaluate(e=>Number(getComputedStyle(e).opacity)>.95));
   await page.screenshot({path:'motion-audit/'+name+'-pass.png'});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),name+' horizontal overflow');
   await page.emulateMedia({reducedMotion:'reduce'});await page.reload();
   await page.locator('.film-stage').scrollIntoViewIfNeeded();
   await page.waitForTimeout(2400);assert.equal(await page.locator('.film-stage').getAttribute('data-film'),'0');
   await page.locator('.film-play').click();assert.equal(await page.locator('.film-stage').getAttribute('data-film'),'1');
   assert.deepEqual(errors,[]);reports.push({name,computedTransformChanged:true,booking:true,confirmation:true,pass:true,reducedMotion:true});
   await ctx.close();
  }finally{await browser.close()}
 }
 console.log('MOTION_BROWSER_SUMMARY '+JSON.stringify(reports));fs.writeFileSync('motion-audit/report.json',JSON.stringify(reports,null,2))
})().catch(e=>{console.error(e);process.exitCode=1});
