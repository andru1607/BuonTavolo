'use strict';
const fs=require('node:fs'),path=require('node:path');
function run(source,qr){
 const passed=[],check=(v,m)=>{if(!v)throw Error(m);passed.push(m)};
 const app={innerHTML:'',classList:{toggle(){}}},toast={textContent:''},handlers={},nodes={},doc={getElementById:id=>id==='app'?app:id==='toast'?toast:app.innerHTML.includes('id="'+id+'"')?(nodes[id]??={value:'',innerHTML:'',handlers:{},addEventListener(n,f){this.handlers[n]=f}}):null,addEventListener:(n,f)=>handlers[n]=f};
 const win={location:{search:'?gd_preview=merchant',origin:'https://buontavolo.vercel.app'},GOODDINER_PUBLIC_CONFIG:{personalReviewsEnabled:true},GoodDinerAuthUX:{emailConfirmed:()=>true},scrollTo(){},confirm:()=>true};
 new Function('window','globalThis',qr)(win,win);new Function('window','document','setTimeout','clearTimeout',source)(win,doc,()=>0,()=>{});
 const gd=win.GD,click=(action,id)=>handlers.click({preventDefault(){},target:{closest:()=>({dataset:{action,id}})}});
 click('booking-merchant');const before=gd.state.bookings.length;check(app.innerHTML.includes('Sospendi'),'Pause visible');
 click('booking-pause-toggle');check(gd.state.bookingSettings.online_paused&&app.innerHTML.includes('Riattiva')&&gd.state.bookings.length===before,'Pause preserves bookings');
 click('booking-pause-toggle');check(!gd.state.bookingSettings.online_paused,'Resume');
 const schedule=gd.state.bookingSchedule,settings=gd.state.bookingSettings;
 gd.state.bookingSchedule=null;gd.render();check(app.innerHTML.includes('data-reception-state="unknown"')&&app.innerHTML.includes('Stato da verificare'),'missing schedule is unknown not active');
 gd.state.bookingSettings={...settings,enabled:false};gd.render();check(app.innerHTML.includes('data-reception-state="disabled"'),'disabled reception explicit');
 gd.state.bookingSettings={...settings,online_paused:true};gd.render();check(app.innerHTML.includes('data-reception-state="paused"')&&!app.innerHTML.includes('data-action="booking-pause-toggle"'),'paused with unknown capacity cannot be resumed from card');
 gd.state.bookingSchedule={...schedule,windows:[{day:1,from:'12:00',to:'12:30'}]};gd.state.bookingSettings={...settings,online_paused:true};gd.render();check(app.innerHTML.includes('data-reception-state="paused"')&&!app.innerHTML.includes('data-action="booking-pause-toggle"'),'invalid hours cannot enable resume');
 gd.state.bookingSettings=settings;gd.render();check(app.innerHTML.includes('data-reception-state="unknown"'),'short service shown as unverified');
 gd.state.bookingSchedule=schedule;gd.state.bookingSettings=settings;gd.render();check(app.innerHTML.includes('data-reception-state="active"'),'known active reception restored');
 click('booking-settings-panel');click('merchant-settings-tab','options');check(app.innerHTML.includes('Gestione tavoli'),'Room preference');
 click('booking-room-toggle');check(!gd.state.bookingSettings.room_enabled&&!app.innerHTML.includes('>Sala</')&&!app.innerHTML.includes('Assegnazione automatica tavoli'),'Room off hides room tools');
 click('booking-room-toggle');check(gd.state.bookingSettings.room_enabled&&app.innerHTML.includes('>Sala</'),'Room restored');
 check(gd.client()===null,'No real writes in demo');return passed;
}
module.exports=run;
if(require.main===module){const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');for(const row of run(read('official.js'),read('qr-core.js')))console.log('PASS '+row);}
