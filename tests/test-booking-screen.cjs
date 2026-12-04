'use strict';
function run(source,qr,css){
 const app={innerHTML:'',classList:{toggle(){}}},toast={textContent:''},handlers={},nodes={},doc={getElementById:id=>id==='app'?app:id==='toast'?toast:app.innerHTML.includes('id="'+id+'"')?(nodes[id]??={value:'',innerHTML:'',handlers:{},addEventListener(n,f){this.handlers[n]=f},focus(){}}):null,addEventListener:(n,f)=>handlers[n]=f};
 const win={location:{search:'?gd_preview=customer',origin:'https://www.gooddiner.it'},GOODDINER_PUBLIC_CONFIG:{personalReviewsEnabled:true},GoodDinerAuthUX:{emailConfirmed:()=>true},scrollTo(){},confirm:()=>true};
 new Function('window','globalThis',qr)(win,win);new Function('window','document','setTimeout','clearTimeout',source)(win,doc,()=>0,()=>{});
 const click=(action,id)=>handlers.click({preventDefault(){},target:{closest:()=>({dataset:{action,id}})}});const passed=[],check=(v,m)=>{if(!v)throw Error(m);passed.push(m)};
 click('booking-open');check(app.innerHTML.includes('gd-booking-client'),'scoped customer booking');check(app.innerHTML.includes('id="gd-booking-search"'),'search retained');click('booking-select','preview-venue-1');
 const form={id:'booking-create-form',elements:{day:{value:new Date(Date.now()+86400000).toISOString().slice(0,10)},party:{value:'8'},name:{value:'Cliente demo'},voucher:{value:''},slot:{value:''}}};
 handlers.submit({preventDefault(){},target:form,submitter:{value:'slots'}});
 check(app.innerHTML.includes('1/10 per assenza senza preavviso'),'ten point scale');check(!source.includes('1 stella su 5'),'old copy removed');check(/name="noShowConsent">/.test(app.innerHTML),'consent not prechecked');check(app.innerHTML.includes('Puoi prenotare anche senza selezionare la casella'),'optional explained');check(app.innerHTML.includes('Prenota ora'),'up to eight immediate');check(app.innerHTML.includes('gd-booking-checkout'),'summary retained');check((app.innerHTML.match(/name="slot" required/g)||[]).length===4,'slot selection required');check(css.includes('.gd-booking-screen input[type=checkbox]{width:22px;height:22px;min-width:22px;min-height:22px;max-width:22px'),'checkbox dimension override');check(css.includes('safe-area-inset-bottom'),'safe-area');
 form.elements.party.value='9';handlers.submit({preventDefault(){},target:form,submitter:{value:'slots'}});check(app.innerHTML.includes('Richiedi prenotazione'),'nine requires confirmation');check(win.GD.client()===null,'no real writes in preview');
 return passed;
}
module.exports=run;
if(require.main===module){const fs=require('node:fs'),path=require('node:path'),read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');for(const row of run(read('official.js'),read('qr-core.js'),read('design-v2.css')))console.log('PASS '+row);}
