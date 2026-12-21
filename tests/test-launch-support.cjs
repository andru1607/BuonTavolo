'use strict';
const fs=require('node:fs'),path=require('node:path');
function run(source,qr){
 const passed=[],check=(v,m)=>{if(!v)throw Error(m);passed.push(m)};
 for(const role of ['customer','merchant']){
 const app={innerHTML:'',classList:{toggle(){}}},toast={textContent:''},handlers={},nodes={},doc={getElementById:id=>id==='app'?app:id==='toast'?toast:app.innerHTML.includes('id="'+id+'"')?(nodes[id]??={value:'',innerHTML:'',handlers:{},addEventListener(n,f){this.handlers[n]=f},focus(){}}):null,addEventListener:(n,f)=>handlers[n]=f};
 const win={location:{search:'?gd_preview='+role,origin:'https://buontavolo.vercel.app'},GOODDINER_PUBLIC_CONFIG:{personalReviewsEnabled:true},GoodDinerAuthUX:{emailConfirmed:()=>true},scrollTo(){},confirm:()=>true};
 new Function('window','globalThis',qr)(win,win);new Function('window','document','setTimeout','clearTimeout',source)(win,doc,()=>0,()=>{});
 const gd=win.GD,click=(action,id)=>handlers.click({preventDefault(){},target:{closest:()=>({dataset:{action,id}})}});
 if(role==='customer'){check(app.innerHTML.includes('Genera QR con condivisione'),'demo shared QR available');click('issue-shared-qr');check(gd.state.qr?.qr_token==='DEMO-ONLY-SHARED'&&gd.state.qr?.shared===true,'demo QR cannot be used as real token');click('issue-qr');check(gd.state.qr?.shared===false,'demo private QR alternative');}
 if(role==='customer'){click('visits');check(app.innerHTML.includes('Recensisci il locale'),'demo reciprocal review action after confirmed visit');click('preview-venue-review','preview-visit-0');check(app.innerHTML.includes('preview-venue-review-form')&&app.innerHTML.includes('24 ore'),'demo 24 hour restaurant review form');}
 if(role==='merchant'){click('profile-tools');check(app.innerHTML.includes('Pubblica scheda'),'publish from merchant profile tools');check(app.innerHTML.includes('gd-launch-steps')&&app.innerHTML.includes('Imposta posizione del locale'),'onboarding includes position and grouped actions');click('launch-publish');check(app.innerHTML.includes('Visibile nella directory')&&gd.state.marketingPartner.published,'demo public toggle');click('launch-publish');check(!gd.state.marketingPartner.published,'demo hide toggle');click('venue-page-edit');check(app.innerHTML.includes('gd-showcase-summary')&&app.innerHTML.includes('0/3 foto caricate'),'editor shows real editorial completion');}
 check(app.innerHTML.includes('gd-notification-bell'),role+' notification bell');click('booking-notices');check(app.innerHTML.includes('Attività GoodDiner')&&app.innerHTML.includes('2 notifiche non lette'),role+' combined notification center');click('booking-notices-read');check(app.innerHTML.includes('0 notifiche non lette'),role+' mark all read');
 click('help');check(app.innerHTML.includes('support-form')&&app.innerHTML.includes('Risposte rapide'),role+' help and request form');
 click('support-refresh');check(app.innerHTML.includes('Nessuna richiesta inviata'),role+' empty ticket history');
 click('privacy-rights');check(app.innerHTML.includes('privacy-request-form'),role+' dedicated privacy rights');
 click('privacy');check(app.innerHTML.includes('VERSIONE PILOTA')&&app.innerHTML.includes('Garante'),role+' accurate pilot privacy');check(app.innerHTML.includes('Alexandru Tutuianu')&&app.innerHTML.includes('mailto:alexandrut04@gmail.com'),role+' confirmed controller and privacy contact');
 click('terms');check(app.innerHTML.includes('Regole di utilizzo')&&app.innerHTML.includes('non condizioni commerciali definitive'),role+' terms accessible');check(app.innerHTML.includes('riservate ai maggiorenni')&&app.innerHTML.includes('negare il servizio in base alla reputazione'),role+' confirmed adult and non-exclusion rules');
 check(gd.client()===null,role+' no live writes in preview');
 }
 return passed;
}
module.exports=run;
if(require.main===module){const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');for(const row of run(read('official.js'),read('qr-core.js')))console.log('PASS '+row);}
