'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium,webkit,devices}=require('playwright');
const origin='http://127.0.0.1:8768';
const profiles=[['iphone-se',webkit,{...devices['iPhone 13'],viewport:{width:320,height:568},screen:{width:320,height:568}}],['iphone-13',webkit,devices['iPhone 13']],['android-small',chromium,{...devices['Pixel 7'],viewport:{width:360,height:800},screen:{width:360,height:800}}],['android-pixel',chromium,devices['Pixel 7']]];
(async()=>{
 fs.mkdirSync('mobile-audit',{recursive:true});
 for(const [name,engine,profile] of profiles){
  const browser=await engine.launch({headless:true});
  try{
   for(const role of ['customer','merchant']){
    const context=await browser.newContext({...profile,serviceWorkers:'block'});
    await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const page=await context.newPage(),errors=[];page.on('pageerror',err=>errors.push(err.message));
    await page.goto(origin+'/?gd_preview='+role,{waitUntil:'load'});
    await page.locator('main.page').waitFor();
    assert.equal(await page.evaluate(()=>window.GD.client()===null),true);
    async function check(label,selector){
     await page.locator(selector).first().waitFor({state:'visible'});
     const data=await page.evaluate(()=>{const root=document.documentElement;const main=document.querySelector('main.page');const items=[...main.querySelectorAll('button,input,select,textarea')].filter(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(el).visibility!=='hidden'&&el.type!=='radio'&&el.type!=='checkbox'&&el.type!=='hidden'&&el.type!=='file'});return {width:root.clientWidth,scrollWidth:root.scrollWidth,small:items.filter(el=>el.getBoundingClientRect().height<43.5).map(el=>(el.textContent||el.name||el.id).slice(0,40))};});
     assert.ok(data.scrollWidth<=data.width+2,name+' '+label+' overflow');
     assert.deepEqual(data.small,[],name+' '+label+' tap targets');
     await page.screenshot({path:'mobile-audit/'+name+'-'+role+'-'+label+'.png',fullPage:true,animations:'disabled'});
    }
    await page.evaluate(()=>{window.GD.state.view='help';window.GD.render();});
    await check('help-editorial','.gd-help-faq');
    await page.locator('#gd-support-search').fill('zz-unmatched-fixture');
    assert.equal(await page.locator('#gd-support-no-results').isVisible(),true);
    await page.locator('#gd-support-search').fill('');
    assert.ok(await page.locator('#gd-support-faq details:visible').count()>0);
    await page.locator('#gd-support-faq details:visible summary').first().click();
    assert.equal(await page.locator('#gd-support-faq details[open]').count(),1);
    if(role==='merchant'){
     await page.evaluate(()=>{window.GD.state.view='marketing';window.GD.state.marketingTab='materials';window.GD.render();});
     await check('marketing-editorial','.gd-marketing-heading');
     assert.equal(await page.locator('.gd-marketing-tabs button[aria-pressed=true]').count(),1);
     await page.evaluate(()=>{window.GD.state.marketingTab='results';window.GD.render();});
     await check('marketing-results-editorial','.gd-marketing-workspace');
     assert.match(await page.locator('.gd-marketing-workspace').innerText(),/Risultati della campagna/);
    }
    assert.deepEqual(errors,[]);
    await context.close();console.log('EDITORIAL_WORKSPACE_PASS',name,role);
   }
  }finally{await browser.close();}
 }
})().catch(err=>{console.error(err);process.exit(1);});
