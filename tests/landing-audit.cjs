'use strict';
const {chromium,webkit,devices}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const origin='http://127.0.0.1:8767';
async function run(){
 const profiles=[['iphone-320',webkit,{...devices['iPhone 13'],viewport:{width:320,height:568},screen:{width:320,height:568}}],['iphone-390',webkit,devices['iPhone 13']],['android-360',chromium,{...devices['Pixel 7'],viewport:{width:360,height:800},screen:{width:360,height:800}}],['desktop-1440',chromium,{viewport:{width:1440,height:900}}]];
 const reports=[];
 for(const [name,engine,profile] of profiles){const browser=await engine.launch({headless:true});try{
  const ctx=await browser.newContext({...profile,serviceWorkers:'block'});await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/scopri.html',{waitUntil:'load'});await page.locator('.gd-primary-cta').waitFor();
  await page.locator('.gd-hero-art img').evaluate(img=>img.decode());
  const report=await page.evaluate(()=>{const a=document.querySelector('.gd-primary-cta').getBoundingClientRect();return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,ctaBottom:a.bottom,ctaHeight:a.height,height:innerHeight,h1:document.querySelector('h1').innerText,heroImage:document.querySelector('.gd-hero-art img').naturalWidth};});
  assert.ok(report.scrollWidth<=report.width+2,name+' overflow');assert.ok(report.ctaBottom<=report.height,name+' primary CTA visible');assert.ok(report.ctaHeight>=44);assert.ok(report.heroImage>0);
  assert.equal(await page.locator('.gd-primary-cta').getAttribute('href'),'/');
  const contrast=await page.evaluate(()=>{
    const lum=s=>s.match(/[0-9.]+/g).slice(0,3).map(Number).map(x=>x/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
    const minBackground=lum('rgb(224, 202, 238)');
    return [...document.querySelectorAll('.gd-landing-hero h1 span,.gd-landing-hero h1 strong,.gd-landing-hero .gd-lead,.gd-landing-hero .gd-micro,.gd-landing-hero .gd-kicker')].map(e=>({label:e.textContent,ratio:(minBackground+.05)/(lum(getComputedStyle(e).color)+.05)}));
  });
  assert.ok(contrast.every(x=>x.ratio>=4.5),name+' insufficient hero text contrast '+JSON.stringify(contrast));

  await page.locator('.gd-public-actions a[href="#come"]').click();await page.waitForFunction(()=>location.hash==='#come');await page.locator('.gd-pass-art img').evaluateAll(imgs=>Promise.all(imgs.map(img=>{img.loading='eager';return img.decode()})));
  const faq=page.locator('.gd-faq details').nth(1);await faq.locator('summary').click();assert.ok(await faq.locator('p').isVisible());
  await page.screenshot({path:'mobile-audit/'+name+'-landing.png',fullPage:true,animations:'disabled'});
  await page.emulateMedia({reducedMotion:'reduce'});await page.reload();assert.equal(await page.locator('.gd-discovery-copy').evaluate(e=>getComputedStyle(e).animationName),'none');
  assert.deepEqual(errors,[]);reports.push({name,...report,reducedMotion:true});
  await ctx.close();
 }finally{await browser.close()}}
 fs.writeFileSync('mobile-audit/landing-report.json',JSON.stringify(reports,null,2));console.log('LANDING_BROWSER_SUMMARY '+JSON.stringify({profiles:reports.length,failures:0}));
}
module.exports=run;
