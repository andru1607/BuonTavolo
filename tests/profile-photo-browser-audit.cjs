'use strict';
const assert=require('node:assert/strict');
const {chromium,webkit,devices}=require('playwright');
const origin='http://127.0.0.1:8768';
(async()=>{
 for(const [name,engine,device] of [['iPhone WebKit',webkit,devices['iPhone 13']],['Android Chromium',chromium,devices['Pixel 7']]]){
  const browser=await engine.launch({headless:true});
  try{
   const ctx=await browser.newContext(device);
   let external=0,errors=[];
   await ctx.route('**/*',r=>{if(r.request().url().startsWith(origin+'/')||r.request().url().startsWith('blob:'+origin+'/'))return r.continue();external++;return r.abort();});
   const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
   await page.goto(origin+'/?gd_preview=customer&gd_photo_preview=1');
   await page.locator('.mobile-nav [data-section="profile"]').click();
   await page.locator('[data-photo-file]').first().waitFor({state:'attached',timeout:10000});
   const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=128;c.height=192;const x=c.getContext('2d');x.fillStyle='#65356f';x.fillRect(0,0,128,192);return c.toDataURL('image/png').split(',')[1];});
   const pick=()=>page.locator('[data-photo-file]').first().setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
   const click=sel=>page.locator(sel).click();
   const confirm=async()=>{try{await page.waitForFunction(()=>!document.querySelector('[data-photo-confirm]').disabled,{},{timeout:20000});}catch(e){const status=await page.locator('[data-photo-status]').textContent();throw Error(name+' photo prepare: '+status+'; page errors: '+errors.join('; '));}};
   assert.equal(await page.locator('[data-photo-share]').isDisabled(),true);
   await pick();await confirm();
   await page.waitForFunction(()=>{const i=document.querySelector('[data-photo-image]');return i?.complete&&i.naturalWidth===128&&i.naturalHeight===128;});
   assert.equal(await page.locator('[data-photo-share]').isDisabled(),true);
   await click('[data-photo-confirm]');
   assert.equal(await page.locator('[data-photo-share]').isDisabled(),true);
   await page.locator('[data-photo-consent]').check();await click('[data-photo-share]');
   assert.match(await page.locator('[data-photo-sharing-status]').innerText(),/simulata attiva/);
   await click('[data-photo-revoke]');assert.match(await page.locator('[data-photo-sharing-status]').innerText(),/non condivisa/);
   await page.locator('[data-photo-consent]').check();await click('[data-photo-share]');
   await pick();await confirm();await click('[data-photo-cancel]');
   assert.match(await page.locator('[data-photo-sharing-status]').innerText(),/simulata attiva/);
   await pick();await confirm();await click('[data-photo-confirm]');
   assert.match(await page.locator('[data-photo-sharing-status]').innerText(),/non condivisa/);
   await page.locator('[data-photo-consent]').check();await pick();await confirm();await click('[data-photo-confirm]');
   assert.equal(await page.locator('[data-photo-consent]').isChecked(),false);assert.equal(await page.locator('[data-photo-share]').isDisabled(),true);
   await click('[data-photo-remove]');assert.equal(await page.locator('[data-photo-initials]').isVisible(),true);
   await page.locator('[data-photo-file]').first().setInputFiles({name:'fake.jpg',mimeType:'image/jpeg',buffer:Buffer.from('not a jpeg')});
   await page.waitForFunction(()=>document.querySelector('[data-photo-status]').textContent.includes('formato'));
   await pick();await confirm();await click('[data-photo-confirm]');
   await page.reload();await page.locator('.mobile-nav [data-section="profile"]').click();
   assert.equal(await page.locator('[data-photo-initials]').isVisible(),true);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),true);
   assert.deepEqual(errors,[]);
   await page.goto(origin+'/?gd_preview=merchant&gd_photo_preview=1');await page.locator('.mobile-nav [data-section="profile"]').click();
   assert.equal(await page.locator('[data-photo-file]').count(),0);
   console.log(name+': photo editor, raster conversion, optional consent, revoke, replacement, reload, invalid file, role isolation PASS; external requests blocked '+external);
   await ctx.close();
  }finally{await browser.close();}
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
