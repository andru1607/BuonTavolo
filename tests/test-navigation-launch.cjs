'use strict';
const fs=require('node:fs'),path=require('node:path');
function run(source,qr){
 const passed=[],check=(v,m)=>{if(!v)throw Error(m);passed.push(m)};
 for(const role of ['customer','merchant']){
 const app={innerHTML:'',classList:{toggle(){}}},toast={textContent:''},handlers={},nodes={},doc={getElementById:id=>id==='app'?app:id==='toast'?toast:app.innerHTML.includes('id="'+id+'"')?(nodes[id]??={value:'',innerHTML:'',handlers:{},addEventListener(n,f){this.handlers[n]=f},focus(){}}):null,addEventListener:(n,f)=>handlers[n]=f};
 const win={location:{search:'?gd_preview='+role,origin:'https://buontavolo.vercel.app'},GOODDINER_PUBLIC_CONFIG:{personalReviewsEnabled:true},GoodDinerAuthUX:{emailConfirmed:()=>true},scrollTo(){},confirm:()=>true};
 new Function('window','globalThis',qr)(win,win);new Function('window','document','setTimeout','clearTimeout',source)(win,doc,()=>0,()=>{});
 const gd=win.GD,click=(action,id)=>handlers.click({preventDefault(){},target:{closest:()=>({dataset:{action,id}})}}),nav=()=>app.innerHTML.match(/<nav class="mobile-nav[^"]*"[^>]*>([\s\S]*?)<\/nav>/)?.[1]||'',sections=()=>[...nav().matchAll(/data-section="([^"]+)"/g)].map(m=>m[1]),active=(id)=>new RegExp('data-section="'+id+'" aria-current="page"').test(nav());
 check(sections().join(',')===(role==='merchant'?'merchant,bookings,scanner,booking-notices':'home,bookings,dinerpass-open,my-bookings,profile'),role+' approved Signature destinations');
 check(active(role==='merchant'?'merchant':'home'),role+' initial home highlighted');
 check(app.innerHTML.includes('data-action="profile"')&&app.innerHTML.includes('aria-label="Apri il profilo"'),role+' account always reachable from header');
 if(role==='customer'){
  check(app.innerHTML.includes('gd-signature-search')&&app.innerHTML.includes('gd-signature-quick'),'Home search and quick links');
  click('dinerpass-open');check(active('dinerpass-open')&&gd.state.view==='dinerpass'&&app.innerHTML.includes('data-action="issue-qr"')&&!app.innerHTML.includes('gd-signature-search'),'Dedicated DinerPass with QR and no discovery');
  click('issue-qr');check(active('dinerpass-open')&&app.innerHTML.includes('DEMO-ONLY-PRIVATE'),'QR generation preserves wallet screen');
  click('home');check(active('home')&&gd.state.view==='app','Home is separate from wallet');
  click('my-bookings');check(active('my-bookings')&&gd.state.customerBookingTab==='history','Direct reservation history');
 }else{
  click('scanner');check(gd.state.view==='preview-scanner','Direct scanner destination');
  click('merchant');check(active('merchant'),'Return to service');
  click('booking-notices');check(active('booking-notices')&&gd.state.view==='booking-notices','Direct alerts destination');
 }
 click('bookings');check(gd.state.view===(role==='merchant'?'booking-merchant':'booking-customer')&&active('bookings'),role+' booking tab routes and highlights');
 click('visits');check(gd.state.section==='visits'&&gd.state.view==='app'&&(role==='merchant'?!nav().includes('aria-current="page"'):active('profile')),role+' activity destination retained');
 if(role==='customer'){click('reviews');check(active('profile')&&app.innerHTML.includes('Le valutazioni ricevute'),'Reviews reachable within activity');click('bookings');click('booking-select','preview-venue-1');check(active('bookings')&&app.innerHTML.includes('booking-create-form'),'Booking details remain highlighted');}
 click('profile');click('profile-panel','privacy');check((role==='merchant'?!nav().includes('aria-current="page"'):active('profile'))&&app.innerHTML.includes('privacy-request-form')&&!app.innerHTML.includes('change-password-form'),role+' focused privacy panel');
 click('profile-panel','account');check(app.innerHTML.includes('change-password-form')&&!app.innerHTML.includes('privacy-request-form'),role+' focused security panel');
 click('profile-panel','tools');check(app.innerHTML.includes('Guida alle funzioni'),role+' tools panel');
 if(role==='merchant'){click('venue-tools');check(gd.state.view==='venue-tools'&&app.innerHTML.includes('Posizione del locale')&&app.innerHTML.includes('data-action="profile-tools"'), 'Venue settings and return');click('profile');click('profile-panel','tools');click('marketing-open');check(active('merchant')&&app.innerHTML.includes('data-gooddiner-watermark="true"'),'Marketing flyer has original watermark');const index=app.innerHTML.indexOf('data-gooddiner-watermark="true"');const after=app.innerHTML.slice(index);check(after.includes('opacity="0.085"')&&after.indexOf('opacity="0.085"')<after.indexOf('Inquadra il QR e registra la visita.'),'Watermark behind instructions');}
 else{click('collection-open');check(active('dinerpass-open')&&app.innerHTML.includes('data-action="dinerpass-open"'),'Collection has DinerPass return');}
 if(role==='merchant'){click('visits');check(app.innerHTML.includes('Richieste da confermare'),'Direct flyer requests from visits');click('marketing-open','checkins');check(gd.state.view==='marketing'&&app.innerHTML.includes('Torna alle presenze')&&app.innerHTML.includes('Richieste di presenza'),'Flyer requests highlighted in visits');click('visits');check(gd.state.section==='visits'&&app.innerHTML.includes('Le visite del locale'),'Return to visits');click('merchant');click('marketing-open');check(active('merchant')&&app.innerHTML.includes('Locandina A5'),'Home marketing opens materials after check-ins');click('marketing-tab','checkins');click('merchant');click('partner-benefits');check(active('merchant')&&gd.state.marketingTab==='partners','Partner shortcut opens partners');}else{click('visits');check(app.innerHTML.includes('data-action="visits" aria-pressed="true"'),'Accessible active activity tab');click('reviews');check(app.innerHTML.includes('data-action="reviews" aria-pressed="true"'),'Accessible active review tab');}
 check(gd.client()===null,role+' isolated preview');
 }
 return passed;
}
module.exports=run;
if(require.main===module){const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');for(const row of run(read('official.js'),read('qr-core.js')))console.log('PASS '+row);}
