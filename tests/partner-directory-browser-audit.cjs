'use strict';
// Browser regression: actual app render, synthetic state only, all external traffic blocked.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium,webkit,devices}=require('playwright');
const origin='http://127.0.0.1:8768';
const profiles=[
 ['iphone-se',webkit,{...devices['iPhone 13'],viewport:{width:320,height:568},screen:{width:320,height:568}}],
 ['iphone-13',webkit,devices['iPhone 13']],
 ['android-small',chromium,{...devices['Pixel 7'],viewport:{width:360,height:800},screen:{width:360,height:800}}],
 ['android-pixel',chromium,devices['Pixel 7']]
];
(async()=>{
 fs.mkdirSync('mobile-audit',{recursive:true});
 for(const [name,engine,profile] of profiles){
  const browser=await engine.launch({headless:true});
  try{
   const context=await browser.newContext({...profile,serviceWorkers:'block'});
   await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
   const page=await context.newPage(),errors=[];
   page.on('pageerror',err=>errors.push(err.message));
   await page.goto(origin+'/?gd_preview=customer&gd_showcase=1',{waitUntil:'load'});
   await page.locator('main.page').waitFor();
   assert.equal(await page.evaluate(()=>window.GD.client()===null),true);
   await page.evaluate(()=>{
    const gd=window.GD,s=gd.state,first=s.discoveryDirectory.find(r=>r.published===true&&r.demo_photo);
    if(!first)throw Error('Missing showcase fixture');
    s.partnerDirectory=[{...first,booking_available:true},{id:'qa-missing-photo',name:'Locale senza fotografia',city:'Garda',published:true,booking_available:false},{id:'qa-unconfirmed',name:'Disponibilità incerta',city:'Affi',published:true},{id:'qa-hidden',name:'Hidden fixture',published:false,booking_available:true}];
    s.partnerQuery='Garda';s.view='partner-directory';s.section='bookings';gd.render();
   });
   await page.locator('.gd-partner-card').first().waitFor();
   assert.equal(await page.locator('.gd-partner-card').count(),3,'only published rows');
   assert.equal(await page.locator('.gd-partner-cover>img').count(),1,'one known photo');
   await page.locator('.gd-partner-cover>img').first().scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>{const i=document.querySelector('.gd-partner-cover>img');return i?.complete&&i.naturalWidth>0;});
   assert.equal(await page.locator('.gd-partner-photo-note').count(),1);
   assert.equal(await page.locator('.gd-partner-placeholder').count(),2);
   assert.equal(await page.locator('.gd-partner-card [data-action="booking-from-map"]').count(),1);
   assert.match(await page.locator('.gd-partner-card').nth(1).innerText(),/Prenotazioni non disponibili/);
   assert.match(await page.locator('.gd-partner-card').nth(2).innerText(),/Disponibilità da verificare/);
   assert.equal(await page.locator('#gd-partner-query').inputValue(),'Garda');
   const bounds=await page.evaluate(()=>({width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,targets:[...document.querySelectorAll('.gd-partner-directory button,.gd-partner-directory input')].map(e=>e.getBoundingClientRect().height)}));
   assert.ok(bounds.scrollWidth<=bounds.width+2,name+' overflow');
   assert.ok(bounds.targets.every(n=>n>=44),name+' touch targets');
   await page.screenshot({path:'mobile-audit/'+name+'-partner-directory.png',fullPage:true,animations:'disabled'});
   await page.evaluate(()=>{window.GD.state.bookingCatalogUnavailable=true;window.GD.render();});
   assert.equal(await page.locator('.gd-partner-card [data-action="booking-from-map"]').count(),0,'catalog failure hides booking action');
   await page.evaluate(()=>{window.GD.state.partnerDirectory=[];window.GD.render();});
   assert.match(await page.locator('.gd-partner-empty').innerText(),/Nessun locale trovato/);
   assert.deepEqual(errors,[]);
   await context.close();
   console.log('PARTNER_DIRECTORY_PASS',name);
  }finally{await browser.close();}
 }
})().catch(err=>{console.error(err);process.exit(1);});
