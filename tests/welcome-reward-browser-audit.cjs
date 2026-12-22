'use strict';
const assert=require('node:assert/strict');
const {chromium,webkit,devices}=require('playwright');
const origin='http://127.0.0.1:8768';
(async()=>{
 for(const [label,engine,device] of [['WebKit 320px',webkit,{...devices['iPhone 13'],viewport:{width:320,height:568},screen:{width:320,height:568}}],['Android Chromium',chromium,devices['Pixel 7']]]){
  const browser=await engine.launch({headless:true});
  try{
   const ctx=await browser.newContext(device);await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
   const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(origin+'/?gd_preview=customer&gd_welcome_preview=1');
   const panel=page.locator('[data-welcome-demo]');await panel.waitFor();
   assert.match(await panel.innerText(),/3 \/ 5/);
   assert.equal(await panel.locator('progress').count(),3);
   const scenario=panel.locator('[data-welcome-scenario]');
   await scenario.selectOption('discount');assert.match(await panel.innerText(),/Sconto del 20%/);assert.equal(await panel.locator('[data-welcome-venue] option').count(),1);
   await panel.getByRole('button',{name:'Attiva premio demo'}).click();assert.match(await panel.innerText(),/Disponibile/);
   await panel.getByRole('button',{name:'Simula riscatto'}).click();assert.match(await panel.innerText(),/Utilizzato/);assert.equal(await panel.getByRole('button',{name:'Simula riscatto'}).count(),0);
   await scenario.selectOption('coffee');assert.match(await panel.innerText(),/Caffè offerto/);assert.equal(await panel.locator('[data-welcome-venue] option').count(),2);
   await panel.locator('[data-welcome-venue]').selectOption({label:'Ristorante demo B'});await panel.getByRole('button',{name:'Attiva premio demo'}).click();assert.match(await panel.innerText(),/Presso Ristorante demo B/);
   await scenario.selectOption('ordinary');assert.match(await panel.innerText(),/4 \/ 10/);
   await scenario.selectOption('held');assert.match(await panel.innerText(),/Da verificare/);assert.equal(await panel.getByRole('button',{name:'Attiva premio demo'}).count(),0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),true);
   await page.reload();await panel.waitFor();assert.match(await panel.innerText(),/3 \/ 5/);
   await page.goto(origin+'/?gd_preview=customer');assert.equal(await panel.count(),0);
   await page.goto(origin+'/?gd_preview=merchant&gd_welcome_preview=1');await panel.waitFor();assert.equal(await panel.locator('[data-welcome-offer=coffee]').isChecked(),false);assert.equal(await panel.locator('[data-welcome-offer=discount]').isChecked(),false);
   await panel.locator('[data-welcome-offer=coffee]').check();await panel.getByRole('button',{name:'Conferma scelte demo'}).click();assert.match(await panel.innerText(),/Scelte demo confermate/);
   await page.reload();await panel.waitFor();assert.equal(await panel.locator('[data-welcome-offer=coffee]').isChecked(),false);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),true);
   assert.deepEqual(errors,[]);await ctx.close();console.log('WELCOME_BROWSER_PASS '+label+' progress, both rewards, venue choice, one-use demo, hold, opt-in and reload; synthetic only');
  }finally{await browser.close();}
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
