'use strict';
const fs=require('node:fs'),path=require('node:path');
function run(source,qr){
 const passed=[],check=(v,m)=>{if(!v)throw Error(m);passed.push(m)};
 for(const role of ['customer','merchant']){
 const app={innerHTML:'',classList:{toggle(){}}},toast={textContent:''},handlers={},nodes={},doc={getElementById:id=>id==='app'?app:id==='toast'?toast:app.innerHTML.includes('id="'+id+'"')?(nodes[id]??={value:'',innerHTML:'',handlers:{},addEventListener(n,f){this.handlers[n]=f},focus(){}}):null,addEventListener:(n,f)=>handlers[n]=f};
 const win={location:{search:'?gd_preview='+role,origin:'https://buontavolo.vercel.app'},GOODDINER_PUBLIC_CONFIG:{personalReviewsEnabled:true},GoodDinerAuthUX:{emailConfirmed:()=>true},scrollTo(){},confirm:()=>true};
 new Function('window','globalThis',qr)(win,win);new Function('window','document','setTimeout','clearTimeout',source)(win,doc,()=>0,()=>{});
 const gd=win.GD,click=(action,id)=>handlers.click({preventDefault(){},target:{closest:()=>({dataset:{action,id}})}}),has=t=>app.innerHTML.includes(t);
 if(role==='customer'){
 click('reviews');check(has('Le valutazioni ricevute')&&!has('Il tuo prossimo buono')&&!has('Le recensioni che hai scritto'),'Received reviews focused');
 click('customer-written-reviews');check(has('Le recensioni che hai scritto')&&!has('Il tuo prossimo buono')&&!has('Le valutazioni ricevute'),'Written reviews focused');
 click('reviews');click('customer-wallet');check(has('Il tuo prossimo buono')&&!has('Le recensioni che hai scritto')&&!has('Le valutazioni ricevute'),'Wallet focused');
 click('reviews');check(has('Le valutazioni ricevute'),'Return to reviews');click('venue-tools');check(gd.state.view!=='venue-tools','Customer cannot open merchant tools');
 }else{
 click('profile');click('profile-panel','tools');click('venue-tools');check(has('Posizione del locale')&&!has('Buoni sconto del locale'),'Location focused');
 click('venue-tools-panel','rewards');check(has('Buoni sconto del locale')&&!has('Posizione del locale'),'Merchant rewards focused');
 click('venue-tools-panel','location');check(has('Posizione del locale')&&!has('Buoni sconto del locale'),'Return to location');
 click('customer-wallet');check(gd.state.view!=='customer-wallet','Merchant cannot open customer wallet');
 }check(gd.client()===null,role+' isolated preview');
 }
 return passed;
}
module.exports=run;
if(require.main===module){const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');for(const row of run(read('official.js'),read('qr-core.js')))console.log('PASS '+row);}
