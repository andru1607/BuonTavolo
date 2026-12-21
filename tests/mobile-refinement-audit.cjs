'use strict';
// Reproduce the reported screenshot defects using synthetic preview data and the
// actual production render function. No external traffic or real accounts.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium,webkit,devices}=require('playwright');
const origin='http://127.0.0.1:8768';
const profiles=[
 ['iphone-se',webkit,{...devices['iPhone 13'],viewport:{width:320,height:568},screen:{width:320,height:568}}],
 ['iphone-13',webkit,{...devices['iPhone 13'],viewport:{width:390,height:844},screen:{width:390,height:844}}],
 ['android-small',chromium,{...devices['Pixel 7'],viewport:{width:360,height:800},screen:{width:360,height:800}}],
 ['android-pixel',chromium,devices['Pixel 7']]
];
const reports=[];
async function frame(page){await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));}
async function run(){
 fs.mkdirSync('mobile-audit',{recursive:true});
 for(const [name,engine,profile] of profiles){
  const browser=await engine.launch({headless:true});
  try{
   for(const role of ['customer','merchant']){
    const ctx=await browser.newContext({...profile,serviceWorkers:'block'});
    await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const page=await ctx.newPage(),errors=[];page.on('pageerror',err=>errors.push(err.message));
    await page.goto(origin+'/?gd_preview='+role,{waitUntil:'load'});
    await page.locator('main.page').waitFor();
    assert.equal(await page.evaluate(()=>window.GD.client()===null),true,'preview isolated');
    // Real render (rather than preview draw) is needed to reproduce route scroll.
    await page.evaluate(()=>window.GD.render());await frame(page);
    const checkShell=async(label,checkTop=true)=>{
      await frame(page);
      const data=await page.evaluate(()=>{
        const header=document.querySelector('.topbar').getBoundingClientRect();
        const nav=document.querySelector('.mobile-nav').getBoundingClientRect();
        const main=document.querySelector('main.page').getBoundingClientRect();
        const root=document.documentElement;
        return {width:root.clientWidth,scrollWidth:root.scrollWidth,height:window.innerHeight,
          headerBottom:header.bottom,mainTop:main.top,navTop:nav.top,navBottom:nav.bottom,navLeft:nav.left,navRight:nav.right,
          scroll:window.scrollY,navTargets:[...document.querySelectorAll('.mobile-nav button')].map(b=>b.getBoundingClientRect().height)};
      });
      assert.ok(data.scrollWidth<=data.width+2,label+' horizontal overflow');
      assert.ok(data.navLeft>=-1&&data.navRight<=data.width+1,label+' navigation overflow');
      assert.ok(data.navBottom<=data.height+2&&data.navBottom>=data.height-2,label+' navigation bottom gap');
      assert.equal(data.navTargets.length,4);assert.ok(data.navTargets.every(h=>h>=44),label+' tap targets');
      if(checkTop){assert.ok(data.scroll<=1,label+' inherited scroll');assert.ok(data.mainTop>=data.headerBottom-1,label+' header overlap');}
      reports.push({name,role,label,...data});
    };
    if(role==='customer'){
      await checkShell('home');
      assert.equal(await page.locator('.gd-home-wallet-heading h2').textContent(),'Il tuo DinerPass');
      await page.screenshot({path:'mobile-audit/'+name+'-refined-home.png',animations:'disabled'});
      const scroll=await page.evaluate(()=>{window.scrollTo({top:250,behavior:'instant'});return window.scrollY;});
      assert.ok(scroll>100,'fixture home must scroll');
      await page.evaluate(()=>window.GD.render());await frame(page);
      assert.ok(Math.abs((await page.evaluate(()=>window.scrollY))-scroll)<8,'same screen refresh must preserve scroll');
      await page.evaluate(()=>{window.GD.state.view='app';window.GD.state.section='visits';window.GD.render();});
      await checkShell('activity after scrolled home');
      const panel=page.locator('#gd-visit-filter-details'),summary=panel.locator('summary');
      assert.equal(await panel.evaluate(n=>n.open),false,'filters collapsed by default');
      assert.ok(await page.locator('#gd-visit-results').isVisible());
      await page.screenshot({path:'mobile-audit/'+name+'-refined-activity.png',animations:'disabled'});
      await summary.click();await page.locator('#gd-visit-day').waitFor({state:'visible'});
      const bounds=await page.locator('#gd-visit-day').evaluate(n=>{const r=n.getBoundingClientRect(),p=n.closest('.field').getBoundingClientRect(),c=n.closest('.gd-visit-filter-card').getBoundingClientRect();return {left:r.left,right:r.right,pLeft:p.left,pRight:p.right,cardRight:c.right};});
      assert.ok(bounds.left>=bounds.pLeft-1&&bounds.right<=bounds.pRight+1&&bounds.right<=bounds.cardRight-2,'native date overflows card');
      await page.locator('#gd-visit-search').fill('zz-no-match-fixture');
      assert.match(await page.locator('#gd-visit-results').textContent(),/Nessuna visita trovata/);
      assert.match(await page.locator('#gd-visit-active-filters').textContent(),/1 filtro attivo/);
      await page.locator('#gd-visit-day').fill('2026-12-03');
      assert.match(await page.locator('#gd-visit-active-filters').textContent(),/2 filtri attivi/);
      await page.screenshot({path:'mobile-audit/'+name+'-refined-activity-filters.png',animations:'disabled'});
      await summary.click();await frame(page);
      assert.equal(await panel.evaluate(n=>n.open),false);
      await page.evaluate(()=>window.GD.render());await frame(page);
      assert.equal(await panel.evaluate(n=>n.open),false,'closed panel preserved on refresh');
      assert.match(await page.locator('#gd-visit-active-filters').textContent(),/2 filtri attivi/);
      await summary.click();await page.locator('#gd-visit-clear').click();
      assert.equal(await page.locator('#gd-visit-active-filters').isHidden(),true);
      assert.equal(await page.locator('#gd-visit-day').inputValue(),'');
      await summary.click();
      await page.evaluate(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));await frame(page);
      const foot=await page.evaluate(()=>({bottom:document.querySelector('.foot').getBoundingClientRect().bottom,nav:document.querySelector('.mobile-nav').getBoundingClientRect().top}));
      assert.ok(foot.bottom<=foot.nav+2,'footer hidden by bottom nav at end of page');
    }else{
      await checkShell('merchant home');
      await page.evaluate(()=>window.scrollTo({top:250,behavior:'instant'}));await frame(page);
      await page.locator('.mobile-nav [data-section="bookings"]').click();
      await page.locator('.gd-booking-manager').waitFor();
      await page.evaluate(()=>window.GD.render());await frame(page);
      // Preview removes its own notice when real render is used. A real route
      // transition while scrolled is also exercised below.
      await page.evaluate(()=>{window.GD.state.view='app';window.GD.state.section='merchant';window.GD.render();window.scrollTo({top:250,behavior:'instant'});});
      await frame(page);
      await page.evaluate(()=>{window.GD.state.view='booking-merchant';window.GD.state.bookingAgendaPanel='service';window.GD.render();});
      await checkShell('agenda after scrolled home');
      assert.equal(await page.locator('.gd-manager-editorial .gd-agenda-refresh').count(),1);
      const order=await page.evaluate(()=>{const a=document.querySelector('.gd-manager-editorial'),b=document.querySelector('.gd-reception'),c=document.querySelector('.gd-manager-tabs'),d=document.querySelector('.gd-service-date');return [a,b,c,d].every(Boolean)&&[a,b,c].every((x,i)=>x.compareDocumentPosition([b,c,d][i])&Node.DOCUMENT_POSITION_FOLLOWING);});
      assert.ok(order,'agenda hierarchy');
      assert.equal(await page.locator('.gd-service-date .gd-booking-history-tabs').count(),1);
      await page.screenshot({path:'mobile-audit/'+name+'-refined-agenda.png',animations:'disabled'});
      await page.locator('.gd-booking-history-tabs [data-action="booking-archive-panel"]').click();
      await page.locator('.gd-service-date h2').filter({hasText:'Archivio prenotazioni'}).waitFor();
      await page.locator('.gd-manager-tabs [data-action="booking-settings-panel"]').click();
      await page.locator('.gd-manager-tabs [data-action="booking-settings-panel"][aria-pressed="true"]').waitFor();
    }
    assert.deepEqual(errors,[],name+' '+role+' browser errors');
    await ctx.close();
   }
  }finally{await browser.close();}
 }
 assert.equal(reports.length,profiles.length*4);
 fs.writeFileSync('mobile-audit/refinement-report.json',JSON.stringify(reports,null,2));
 console.log('REFINEMENT_SUMMARY '+JSON.stringify({profiles:profiles.length,shellChecks:reports.length,failures:0,fixtureOnly:true}));
}
run().catch(e=>{fs.mkdirSync('mobile-audit',{recursive:true});fs.writeFileSync('mobile-audit/refinement-report.json',JSON.stringify(reports,null,2));console.error(e);process.exitCode=1;});
