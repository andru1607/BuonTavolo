'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
(async()=>{
 const app={innerHTML:'',classList:{toggle(){}}},toast={textContent:''},handlers={};
 const doc={getElementById:id=>id==='app'?app:id==='toast'?toast:null,addEventListener:(n,f)=>handlers[n]=f};
 const win={location:{search:'?gd_preview=merchant',origin:'https://buontavolo.vercel.app'},GOODDINER_PUBLIC_CONFIG:{personalReviewsEnabled:true},GoodDinerAuthUX:{emailConfirmed:()=>true},scrollTo(){},confirm:()=>true};
 new Function('window','globalThis',read('qr-core.js'))(win,win);
 new Function('window','document','setTimeout','clearTimeout',read('official.js'))(win,doc,()=>0,()=>{});
 const click=(action,id)=>handlers.click({preventDefault(){},target:{closest:()=>({dataset:{action,id}})}});
 click('profile');assert.match(app.innerHTML,/I miei ristoranti/);assert.match(app.innerHTML,/\+ Aggiungi ristorante/);
 click('venue-add');assert.match(app.innerHTML,/id="application-form"/);
 click('profile-tools');click('venue-page-edit','preview-only-venue');
 assert.match(app.innerHTML,/Vetrina del ristorante/);assert.match(app.innerHTML,/name="menu_enabled"/);assert.match(app.innerHTML,/name="photo2"/);
 click('venue-page-edit','foreign-venue');assert.equal(win.GD.state.venuePage.id,'preview-only-venue');
 click('venue-showcase-publish');assert.equal(win.GD.state.venuePage.published,true);assert.equal(win.GD.client(),null);
 console.log('PASS: add venue and showcase navigation in isolated preview');
})().catch(err=>{console.error(err);process.exitCode=1;});
