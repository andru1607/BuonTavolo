'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
for(const role of ['merchant','customer']){
 const app={innerHTML:'',classList:{toggle(){}}},toast={textContent:''},handlers={};
 const doc={getElementById:id=>id==='app'?app:id==='toast'?toast:null,addEventListener:(n,f)=>handlers[n]=f};
 const win={location:{search:'?gd_preview='+role,origin:'https://buontavolo.vercel.app'},GOODDINER_PUBLIC_CONFIG:{personalReviewsEnabled:true},GoodDinerAuthUX:{emailConfirmed:()=>true},scrollTo(){},confirm:()=>true};
 new Function('window','globalThis',read('qr-core.js'))(win,win);
 new Function('window','document','setTimeout','clearTimeout',read('official.js'))(win,doc,()=>0,()=>{});
 const click=(action,id,kind)=>handlers.click({preventDefault(){},target:{closest:()=>({dataset:{action,id,kind}})}});
 if(role==='merchant'){
 win.GD.state.restaurants.push({id:'second',owner_id:'preview-only-user',name:'Seconda sede demo',city:'Altro Comune',verified_at:'2026-01-01'});
 win.GD.state.applications.push({id:'pending',restaurant_name:'Sede in attesa',city:'Terzo Comune',status:'pending'});
 click('profile');assert.match(app.innerHTML,/Imposta o modifica posizione/);
 click('owned-location-open','second','restaurant');assert.match(app.innerHTML,/Seconda sede demo/);assert.match(app.innerHTML,/Altro Comune/);assert.match(app.innerHTML,/owned-location-form/);
 click('owned-location-open','foreign','restaurant');assert.equal(win.GD.state.ownedVenueLocation.id,'second');
 click('profile-tools');click('owned-location-open','pending','application');assert.match(app.innerHTML,/Sede in attesa/);assert.match(app.innerHTML,/Terzo Comune/);
 }else{click('profile');assert.doesNotMatch(app.innerHTML,/owned-location-open/);}
 assert.equal(win.GD.client(),null);
}
console.log('PASS: independently edit verified/pending venues, reject foreign target, no customer access');
