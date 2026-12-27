'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'..','official.js'),'utf8');
const start=source.indexOf('  function bookingMailEntry('),end=source.indexOf('  function bookingNoticeView(',start);
assert.ok(start>=0&&end>start);
const setup=new Function('code',String.raw`
 let accountLoadGeneration=1;
 const id='00000000-0000-4000-8000-000000000003',other='00000000-0000-4000-8000-000000000004';
 const state={user:{id:'u1',email_confirmed_at:'confirmed'},profile:{id:'u1'},side:'customer',view:'app',section:'pass',merchantLicense:{is_usable:true}};
 const calls=[],toasts=[],history=[],window={location:{search:'?gd_booking_id='+id,hash:'',pathname:'/'},history:{replaceState:(a,b,c)=>{history.push(c);window.location.search='';}}};
 let venue=id;
 const isAnon=()=>!!state.user?.is_anonymous,verifiedRestaurant=()=>({id:venue}),romeDay=()=>'2026-12-27',render=()=>{},toast=x=>toasts.push(x);
 let failure=false,stale=false;
 const openNoticeBooking=async id=>{calls.push(['customer',id]);if(stale)accountLoadGeneration++;if(failure)throw Error('fixture');};
 const openBookings=async(...args)=>{calls.push(['merchant',...args]);if(failure)throw Error('fixture');};
 const f=eval('(function(){'+code+';return {bookingMailEntry,openBookingMailEntry};})()');
 return {...f,id,other,state,window,calls,toasts,history,venue:x=>venue=x,fail:(s=false)=>{failure=true;stale=s;}};
 `);
(async()=>{
 let h=setup(source.slice(start,end));
 const parse=h.bookingMailEntry,id=h.id,other=h.other;
 assert.deepEqual(parse('?gd_booking_id='+id),{kind:'customer',id});
 assert.deepEqual(parse('?gd_booking_agenda=1&gd_venue='+id),{kind:'merchant',id});
 for(const query of ['', '?gd_booking_id=bad','?gd_booking_id='+id+'&gd_booking_id='+other,'?gd_booking_id='+id+'&gd_booking_agenda=1','?gd_booking_agenda=0&gd_venue='+id,'?gd_booking_agenda=1&gd_venue='+id+'&gd_venue='+other,'?gd_booking_id='+id+'&gd_notifications=1','?gd_booking_id='+id+'&gd_preview=customer'])assert.equal(parse(query),null);
 assert.equal(parse('?gd_booking_id='+id,'#type=recovery'),null);
 await h.openBookingMailEntry();assert.deepEqual(h.calls,[['customer',id]]);assert.deepEqual(h.history,['/']);await h.openBookingMailEntry();assert.equal(h.calls.length,1);
 for(const change of [h=>h.state.user=null,h=>h.state.profile=null,h=>h.state.user.email_confirmed_at=null,h=>h.state.user.is_anonymous=true,h=>h.state.view='reset',h=>h.state.user.id='preview-only-user']){
  h=setup(source.slice(start,end));change(h);await h.openBookingMailEntry();assert.equal(h.calls.length,0);assert.equal(h.history.length,0);
 }
 h=setup(source.slice(start,end));h.state.side='merchant';await h.openBookingMailEntry();assert.equal(h.calls.length,0);
 h=setup(source.slice(start,end));h.state.side='merchant';h.window.location.search='?gd_booking_agenda=1&gd_venue='+id;await h.openBookingMailEntry();assert.deepEqual(h.calls,[['merchant',true,null,'2026-12-27']]);
 for(const change of [h=>h.venue(other),h=>h.state.merchantLicense=null,h=>h.state.merchantLicense.is_usable=false]){
  h=setup(source.slice(start,end));h.state.side='merchant';h.window.location.search='?gd_booking_agenda=1&gd_venue='+id;change(h);await h.openBookingMailEntry();assert.equal(h.calls.length,0);assert.equal(h.toasts.length,1);
 }
 h=setup(source.slice(start,end));h.fail();await h.openBookingMailEntry();assert.equal(h.toasts.length,1);
 h=setup(source.slice(start,end));h.fail(true);await h.openBookingMailEntry();assert.equal(h.toasts.length,0);
 assert.ok(source.includes('if(generation===accountLoadGeneration)await openBookingMailEntry();'));
 console.log('PASS booking mail route parsing, one-time consumption, role/venue checks and existing navigation delegation; synthetic only');
})().catch(err=>{console.error(err.message);process.exitCode=1;});
