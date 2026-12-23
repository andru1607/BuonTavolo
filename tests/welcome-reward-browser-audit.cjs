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
   // Mount the gated runtime with synthetic merchant receipts. Invalidate the original
   // user action on hide/show even if the same merchant and venue are still selected.
   // Keep the isolated runtime fixture off the demo's fixed mobile navigation.
   const fixtureUrl=origin+'/__welcome-runtime-fixture.html';
   await ctx.route(fixtureUrl,route=>route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body></body></html>'}));
   await page.goto(fixtureUrl);
   assert.equal(await page.evaluate(()=>document.contentType),'text/html');
   // Serve the repository scripts with an explicit UTF-8 charset. WebKit otherwise
   // decodes the isolated fixture scripts as Windows-1252.
   const fs=require('node:fs'),path=require('node:path');
   for(const file of ['welcome-qr-attribution.js','welcome-reward-demo.js','welcome-reward-runtime.js']){
    const url=origin+'/client/candidates/'+file;
    await ctx.route(url,route=>route.fulfill({status:200,contentType:'application/javascript; charset=utf-8',body:fs.readFileSync(path.join(__dirname,'../client/candidates',file))}));
    await page.addScriptTag({url});
   }
   await page.evaluate(()=>{
    const venue='30000000-0000-4000-8000-000000000001',campaign='40000000-0000-4000-8000-000000000001',scope={id:'10000000-0000-4000-8000-000000000001',epoch:1,role:'merchant',venue};
    const link=window.GoodDinerWelcomeQR.makeLink(venue,'a'.repeat(64));
    let hidden=false,delay=false,release=null,prints=0;
    Object.defineProperty(document,'hidden',{configurable:true,get:()=>hidden});
    const root=document.createElement('div');root.id='welcome-runtime-race';document.body.append(root);
    const client={capture:()=>scope,current:()=>true,marketing:async()=>({restaurant_id:venue,coffee:true,discount:false,campaign_id:campaign,slots_remaining:499}),reprint:async()=>{if(delay){delay=false;await new Promise(r=>{release=r;});release=null;}return {campaign_id:campaign,link};}};
    const mounted=window.GoodDinerWelcomeRuntime.mount(root,{client,mode:'marketing',printFlyer:async()=>{prints++;}});
    window.welcomeRace={link,delay:()=>{delay=true;},pending:()=>!!release,release:()=>release(),flip:()=>{hidden=true;document.dispatchEvent(new Event('visibilitychange'));hidden=false;document.dispatchEvent(new Event('visibilitychange'));},prints:()=>prints,dispose:()=>{mounted.dispose();root.remove();delete document.hidden;delete window.welcomeRace;}};
   });
   const runtime=page.locator('#welcome-runtime-race');
   const verify=async()=>{await runtime.getByText('Dati verificati.',{exact:true}).waitFor({timeout:10000});const field=runtime.locator('label').filter({hasText:'Link promozionale già salvato'}).locator('input[type=url]');assert.equal(await field.count(),1,'Expected unique promotion link input; panel: '+await runtime.innerText());await field.fill(await page.evaluate(()=>window.welcomeRace.link));await runtime.getByRole('button',{name:'Verifica link per ristampa'}).click();await runtime.getByRole('button',{name:'Scarica Locandina A5 bonus PDF'}).waitFor();};
   await verify();
   await page.evaluate(()=>window.welcomeRace.delay());
   await runtime.getByRole('button',{name:'Scarica Locandina A5 bonus PDF'}).click();
   await page.waitForFunction(()=>window.welcomeRace.pending());
   await page.evaluate(()=>{window.welcomeRace.flip();window.welcomeRace.release();});
   await runtime.getByText('Aggiorna per consultare i premi.',{exact:true}).waitFor({timeout:10000});
   assert.equal(await page.evaluate(()=>window.welcomeRace.prints()),0,'stale export must not execute after hide/show');
   await runtime.getByRole('button',{name:'Aggiorna premi'}).click();await verify();
   await runtime.getByRole('button',{name:'Scarica Locandina A5 bonus PDF'}).click();
   await page.waitForFunction(()=>window.welcomeRace.prints()===1);
   await page.evaluate(()=>window.welcomeRace.dispose());
   console.log('WELCOME_REPRINT_VISIBILITY_PASS '+label+' stale action blocked, fresh action succeeds');
   // Verified historic route is the only result that reveals historic progress.
   await page.evaluate(()=>{
    const root=document.createElement('div'),legacy=document.createElement('div');root.id='welcome-wallet-state';legacy.id='legacy-progress-fixture';legacy.hidden=true;document.body.append(root,legacy);
    const scope={id:'10000000-0000-4000-8000-000000000001',epoch:1,role:'customer',venue:null};
    let answer={available:false,legacy:true};const client={capture:()=>scope,current:()=>true,progress:async()=>{if(answer===null)throw Error('fixture unavailable');return answer;}};
    const mounted=window.GoodDinerWelcomeRuntime.mount(root,{client,mode:'wallet',onWalletState:r=>{legacy.hidden=r?.legacy!==true;}});
    window.walletFixture={set:r=>answer=r,dispose:()=>{mounted.dispose();root.remove();legacy.remove();delete window.walletFixture;}};
   });
   const wallet=page.locator('#welcome-wallet-state'),legacy=page.locator('#legacy-progress-fixture');
   await wallet.getByText('Il tuo account resta nel programma storico.').waitFor();
   assert.equal(await legacy.evaluate(el=>el.hidden),false);
   for(const receipt of [{available:true,welcome:true,threshold:5,positive:0,venues:[],awards:[]},{available:false},null]){
    await page.evaluate(r=>window.walletFixture.set(r),receipt);
    await wallet.getByRole('button',{name:'Aggiorna premi'}).click();
    await wallet.getByText(receipt===null?'Esito da verificare. Aggiorna lo stato prima di riprovare.':'Dati verificati.',{exact:true}).waitFor();
    assert.equal(await legacy.evaluate(el=>el.hidden),true);
   }
   await page.evaluate(()=>window.walletFixture.dispose());
   console.log('WELCOME_WALLET_ROUTE_PASS '+label+' verified legacy only; new, unavailable and error hide old progress');
   assert.deepEqual(errors,[]);await ctx.close();console.log('WELCOME_BROWSER_PASS '+label+' progress, both rewards, venue choice, one-use demo, hold, opt-in and reload; synthetic only');
  }finally{await browser.close();}
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
