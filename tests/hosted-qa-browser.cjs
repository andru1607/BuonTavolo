'use strict';
// Exact checked-out frontend served into browser by local route fulfillment.
// All Auth/PostgREST RPC traffic is genuine HTTPS to the isolated hosted QA project.
// Never print credentials, response bodies, session tokens or QR values.
const fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict');
const {chromium,webkit,devices}=require('playwright');
const QA='https://mjyrzssdsxojbbahaome.supabase.co';
const ORIGIN='https://buontavolo-git-qa-hosted-mobile-dec21-alexs-projects-6caacd12.vercel.app';
const VENUE='5928c530-1548-4253-9f2c-9fb11b66713a',OTHER_VENUE='30b8a1b4-3ec5-4e2d-a59b-2e81065fd2d0';
const CUSTOMER='94a2afca-bcc1-4e6a-ace5-d23f20b22ace',MERCHANT='0a2eb7d7-dc33-46cf-872c-625ee563a31e',OTHER_CUSTOMER='2351b8eb-2e2b-4d0c-b5bd-0cf56a7ca8b1';
const KEY=fs.readFileSync('config.js','utf8').match(/supabasePublishableKey:\s*"(sb_publishable_[A-Za-z0-9_-]+)"/)?.[1];
const CSP=JSON.parse(fs.readFileSync('vercel.json','utf8')).headers[0].headers.find(x=>x.key==='Content-Security-Policy').value;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2'};
const root=process.cwd();
let stage='preflight',browser,contexts=[],pages=[],events=[],result=[];
const pass=(label)=>{result.push(label);console.log('PASS '+label);};
async function credentials(){
 assert.ok(KEY&&process.env.GITHUB_REPOSITORY==='andru1607/BuonTavolo'&&process.env.GITHUB_REF==='refs/heads/qa/hosted-mobile-dec21');
 const u=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
 u.searchParams.set('audience','urn:gooddiner-qa-browser-dec21');
 const id=await fetch(u,{headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},redirect:'error'});
 if(!id.ok)throw Error('OIDC unavailable');
 const token=(await id.json()).value;
 const response=await fetch(QA+'/functions/v1/gooddiner-qa-browser-lease',{method:'POST',headers:{apikey:KEY,'x-gd-qa-oidc':token},redirect:'error'});
 if(!response.ok)throw Error('Lease status '+response.status);
 const payload=await response.json();
 assert.equal(payload.credentials.length,2);
 return Object.fromEntries(payload.credentials.map(x=>[x.role,x]));
}
async function session(engine,profile,account,expected,side){
 const context=await engine.newContext({...profile,serviceWorkers:'block'});contexts.push(context);
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin===QA||u.origin==='https://cdn.jsdelivr.net')return route.continue();
  if(u.origin!==ORIGIN)return route.abort();
  const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
  return route.fulfill({path:file,contentType:types[path.extname(file)]||'application/octet-stream',headers:{'Content-Security-Policy':CSP,'Cache-Control':'no-store'}});
 });
 const page=await context.newPage();pages.push(page);
 page.on('pageerror',()=>events.push('pageerror'));
 page.on('response',r=>{if(r.url().startsWith(QA+'/auth/v1/token')&&r.status()===200)events.push('real auth login');});
 await page.goto(ORIGIN+'/',{waitUntil:'load'});
 await page.waitForFunction(()=>window.GD?.client()!=null,{},{timeout:25000});
 await page.locator('[data-action="signin"]:visible').first().click();
 await page.locator('#gd-signin-email').fill(account.email);
 await page.locator('#gd-signin-password').fill(account.password);
 await page.locator('#signin-form button[type=submit]').click();
 await page.waitForFunction(({expected,side})=>window.GD?.state?.user?.id===expected&&GD.state.profile?.id===expected&&GD.state.side===side&&GD.state.view==='app'&&!GD.state.busy,{expected,side},{timeout:35000});
 const valid=await page.evaluate(async()=>{const r=await GD.client().auth.getUser();return !r.error&&r.data.user.id===GD.state.user.id;});
 assert.equal(valid,true);
 return page;
}
async function rpc(page,name,args){
 const r=await page.evaluate(async({name,args})=>{const r=await GD.client().rpc(name,args);return {data:r.data,error:!!r.error};},{name,args});
 return r;
}
async function action(page,name){await page.locator('[data-action="'+name+'"]:visible').first().click();}
async function uiShell(page){
 const v=await page.evaluate(()=>{const main=document.querySelector('main.page').getBoundingClientRect(),h=document.querySelector('.topbar').getBoundingClientRect(),nav=document.querySelector('.mobile-nav').getBoundingClientRect();return {mainTop:main.top,headerBottom:h.bottom,navBottom:nav.bottom,viewport:innerHeight,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth};});
 assert.ok(v.overflow<=2&&v.mainTop>=v.headerBottom-1&&Math.abs(v.navBottom-v.viewport)<=2);
}
(async()=>{
 let bookingId=null;
 try{
  stage='one-time GitHub OIDC lease';const accounts=await credentials();pass('authorized one-time QA credential lease');
  stage='Chromium real customer login';browser=await chromium.launch({headless:true});
  const customer=await session(browser,devices['Pixel 7'],accounts.customer,CUSTOMER,'customer');await uiShell(customer);pass('customer login and authenticated Home');
  stage='Chromium real merchant login';const merchant=await session(browser,devices['Pixel 7'],accounts.merchant,MERCHANT,'merchant');await uiShell(merchant);pass('merchant login and verified venue');
  stage='data isolation';const foreign=await customer.evaluate(async id=>{const r=await GD.client().from('profiles').select('id').eq('id',id);return r.error?null:r.data.length;},OTHER_CUSTOMER);assert.equal(foreign,0);
  assert.equal((await rpc(merchant,'gooddiner_bookings',{p_action:'list',p_payload:{mode:'merchant',restaurant_id:OTHER_VENUE,scope:'service'}})).error,true);pass('real Data API row isolation and foreign venue denial');
  stage='customer opens Esplora from mobile navigation';await customer.locator('.mobile-nav [data-section="bookings"]').click();
  await customer.waitForFunction(()=>GD.state.view==='booking-customer'&&!GD.state.busy,{},{timeout:25000});
  const catalog=await rpc(customer,'gooddiner_bookings',{p_action:'catalog',p_payload:{}});assert.equal(catalog.error,false);assert.ok(catalog.data.some(v=>v.id===VENUE));pass('real booking catalog accessible from Esplora');
  stage='customer selects QA venue';
  await customer.locator('[data-action="booking-select"][data-id="'+VENUE+'"]').first().waitFor({timeout:30000});
  await customer.locator('[data-action="booking-select"][data-id="'+VENUE+'"]').first().click();
  stage='customer selects date and guests';const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+2*86400000));
  await customer.locator('#booking-create-form input[name=day]').fill(day);
  await customer.locator('#booking-create-form select[name=party]').selectOption('2');
  await customer.locator('#booking-create-form button[value=slots]').click();
  stage='actual slot query';await customer.locator('#booking-create-form input[name=slot]').first().waitFor({timeout:25000});
  await customer.locator('#booking-create-form input[name=slot]').first().check();
  await customer.locator('#booking-create-form input[name=name]').fill('QA Browser 21');
  stage='customer submits booking';await customer.locator('#booking-create-form .gd-booking-checkout button[type=submit]').click();
  await customer.waitForFunction(()=>GD.state.bookings.some(b=>b.booking_name==='QA Browser 21'&&b.status==='confirmed'),{},{timeout:35000});
  bookingId=await customer.evaluate(()=>GD.state.bookings.find(b=>b.booking_name==='QA Browser 21'&&b.status==='confirmed').id);pass('real customer form and instant booking');
  stage='merchant opens actual agenda';await merchant.locator('.mobile-nav [data-section="bookings"]').click();await merchant.locator('.gd-booking-manager').waitFor();
  await action(merchant,'booking-agenda-all');
  await merchant.waitForFunction(id=>GD.state.bookings.some(b=>b.id===id&&b.status==='confirmed'),bookingId,{timeout:35000});
  assert.ok(await merchant.locator('.gd-booking-list').innerText().then(x=>x.includes('QA Browser 21')));pass('merchant agenda receives actual customer booking');
  stage='customer cancellation';customer.on('dialog',d=>d.accept());await customer.locator('[data-action="booking-cancel"][data-id="'+bookingId+'"]:visible').first().click();
  // UI action may still be in flight; wait for its completed state before checking persisted data.
  await customer.waitForFunction(()=>!GD.state.busy,{},{timeout:25000});
  const after=await rpc(customer,'gooddiner_bookings',{p_action:'list',p_payload:{mode:'customer',scope:'history',page_size:50}});
  assert.equal(after.error,false);assert.ok(after.data.some(b=>b.id===bookingId&&b.status==='cancelled'));bookingId=null;pass('customer cancellation persists in hosted database');
  stage='DinerPass real QR and presence';
  await customer.locator('.mobile-nav [data-section="pass"]').click();
  await action(customer,'issue-qr');await customer.waitForFunction(()=>/^GD1:/.test(GD.state.qr?.qr_token||''),{},{timeout:25000});
  const token=await customer.evaluate(()=>GD.state.qr.qr_token);
  await merchant.locator('.mobile-nav [data-section="merchant"]').click();
  await action(merchant,'scanner');await merchant.locator('#gd-scan-token').fill(token);await merchant.locator('#scan-form button[type=submit]').click();
  await merchant.waitForFunction(()=>GD.state.visits.some(v=>v.customer_id==='94a2afca-bcc1-4e6a-ace5-d23f20b22ace'&&v.status==='confirmed'),{},{timeout:30000});
  assert.equal((await rpc(merchant,'checkin_guest',{p_qr_token:token,p_restaurant_id:VENUE})).error,true);pass('DinerPass QR, actual check-in and replay rejection');
  stage='customer activity with actual visit';
  await customer.reload({waitUntil:'load'});await customer.waitForFunction(id=>GD.state.user?.id===id&&GD.state.view==='app'&&!GD.state.busy,CUSTOMER,{timeout:30000});
  await customer.locator('.mobile-nav [data-section="visits"]').click();await customer.locator('#gd-visit-results').waitFor();
  assert.ok((await customer.locator('#gd-visit-results').innerText()).includes('QA Ristorante Alfa'));pass('real visit visible in customer activity');
  stage='real WebKit customer and merchant login';const wk=await webkit.launch({headless:true});
  try{const c=await session(wk,devices['iPhone 13'],accounts.customer,CUSTOMER,'customer');await uiShell(c);const m=await session(wk,devices['iPhone 13'],accounts.merchant,MERCHANT,'merchant');await uiShell(m);pass('WebKit iPhone profile authenticated customer and merchant');}finally{for(const p of pages.filter(p=>p.context().browser()===wk)){try{await p.evaluate(()=>GD.client()?.auth.signOut({scope:'local'}));}catch{}}await wk.close();}
  stage='browser errors';assert.ok(events.filter(x=>x==='real auth login').length>=4);assert.equal(events.filter(x=>x==='pageerror').length,0);
  pass('no unhandled browser errors');console.log('HOSTED_QA_SUMMARY '+JSON.stringify({checks:result.length,realAuthLogins:events.filter(x=>x==='real auth login').length,realHostedBackend:true,frontendDelivery:'checked-out static files with QA CSP',failures:0}));
 }catch{console.error('HOSTED_QA_FAIL '+stage);for(const p of pages){try{const diagnostic=await p.evaluate(()=>({side:GD.state.side,view:GD.state.view,section:GD.state.section,busy:GD.state.busy,catalogLength:GD.state.bookingCatalog?.length,catalogUnavailable:GD.state.bookingCatalogUnavailable,bookingCount:GD.state.bookings?.length,partial:GD.state.bookingPartial,nav:!!document.querySelector('.mobile-nav'),bookingForm:!!document.querySelector('#booking-create-form'),slotCount:document.querySelectorAll('input[name=slot]').length}));console.log('SAFE_QA_STATE '+JSON.stringify(diagnostic));}catch{}}process.exitCode=1;}
 finally{
  for(const p of pages){try{await p.evaluate(()=>GD.client()?.auth.signOut({scope:'local'}));}catch{}}
  for(const c of contexts){try{await c.close();}catch{}}
  if(browser)await browser.close();
 }
})();
