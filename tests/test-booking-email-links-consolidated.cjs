'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const src=fs.readFileSync('official.js','utf8');
const a=src.indexOf('  function bookingEmailRoute('),b=src.indexOf('  function restoreSelectedVenue(',a),c=src.indexOf('  async function openNoticeBooking('),d=src.indexOf('  function bookingNoticeView(',c);
assert.ok(a>=0&&b>a&&c>=0&&d>c);
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',C='00000000-0000-4000-8000-000000000003';
const make=new Function('url','options','A','B','C',src.slice(a,b)+src.slice(c,d)+String.raw`
 let accountLoadGeneration=1,venueScopeGeneration=1,selection=options.selection||B,focus=[],messages=[],rewritten=[],calls=[],renders=0;
 const state={side:options.side||'customer',view:options.view||'app',user:options.noUser?null:{id:'fixture',email_confirmed_at:options.unconfirmed?null:'yes'},merchantLicense:{is_usable:!options.noLicense},bookings:[],bookingAgendaPanel:'service'};
 const window={location:new URL(url),history:{replaceState(a,b,path){rewritten.push(path);window.location=new URL(path,window.location);}},GoodDinerAuthUX:{emailConfirmed:u=>!!u?.email_confirmed_at}};
 const verifiedOwnedVenues=()=>options.owned===false?[]:[{id:A},{id:B}],verifiedRestaurant=()=>({id:selection}),toast=x=>messages.push(x),render=()=>renders++,busy=()=>{};
 const document={getElementById:id=>({focus(){focus.push(id)},scrollIntoView(){}})};
 const readWithDeadline=f=>f(),bookingArchived=()=>false,romeDay=()=> '2026-12-22';
 const bookingRPC=async(action,payload)=>{calls.push({action,payload});if(options.swap){state.user={id:'other'};accountLoadGeneration++;}return options.missing?[]:options.wrongReceipt?[{id:A,restaurant_id:A,starts_at:'2026-12-22T18:00:00Z'}]:[{id:C,restaurant_id:A,starts_at:'2026-12-22T18:00:00Z'}];};
 const openBookings=async(merchant,venue,day)=>{calls.push({merchant,venue,day});state.view=merchant?'booking-merchant':'booking-customer';state.bookings=[];};
 return {state,focus,messages,rewritten,calls,parse:bookingEmailRoute,venue:bookingEmailVenue,handle:handleBookingEmailLink,select:id=>selection=id,renders:()=>renders};
`);
const origin='https://www.gooddiner.it/';
async function scenario(query,opt={}){const h=make(origin+query,opt,A,B,C),route=h.parse();const v=h.venue(route);if(v)h.select(v.id);await h.handle(route);return h;}
(async()=>{
 let h=await scenario('?gd_booking_id='+C+'&other=1#keep');
 assert.equal(h.calls[0].action,'list');assert.deepEqual(h.calls[0].payload,{mode:'customer',booking_id:C});assert.equal(h.state.bookings[0].id,C);assert.equal(h.state.customerBookingTab,'history');assert.deepEqual(h.focus,['booking-card-'+C]);assert.deepEqual(h.rewritten,['/?other=1#keep']);
 for(const opt of [{missing:true},{wrongReceipt:true},{swap:true}]){h=await scenario('?gd_booking_id='+C,opt);assert.equal(h.focus.length,0);assert.equal(h.state.bookings.length,0);assert.equal(h.calls.length,1);}
 for(const opt of [{side:'merchant'},{unconfirmed:true},{view:'reset'},{noUser:true}]){h=await scenario('?gd_booking_id='+C,opt);assert.equal(h.calls.length,0);if(opt.view==='reset'||opt.noUser)assert.equal(h.rewritten.length,0);}
 h=await scenario('?gd_booking_agenda=1&gd_venue='+A,{side:'merchant'});assert.deepEqual(h.calls,[{merchant:true,venue:A,day:''}]);
 for(const opt of [{side:'merchant',owned:false},{side:'merchant',noLicense:true},{side:'customer'},{side:'merchant',unconfirmed:true}]){h=await scenario('?gd_booking_agenda=1&gd_venue='+A,opt);assert.equal(h.calls.length,0);}
 for(const query of ['?gd_booking_id=bad','?gd_booking_id='+C+'&gd_booking_id='+A,'?gd_booking_id='+C+'&gd_booking_agenda=1&gd_venue='+A,'?gd_booking_agenda=1&gd_booking_agenda=1&gd_venue='+A,'?gd_venue='+A,'?gd_booking_agenda=1&gd_venue='+A+'&gd_venue='+B]){h=await scenario(query,{side:'merchant'});assert.equal(h.calls.length,0);assert.equal(h.focus.length,0);}
 assert.ok(src.includes("if(emailVenue&&state.selectedVenueId!==emailVenue.id){clearVenueScope();rememberSelectedVenue(emailVenue.id);}"));
 assert.ok(src.includes("if(emailLink){await handleBookingEmailLink(emailLink);if(generation!==accountLoadGeneration)return;}"));
 assert.ok(src.includes("venueId&&venueId!==venue.id"));
 console.log('PASS booking e-mail link: exact authorized record lookup, post-login route, multi-venue ownership, malformed/stale/foreign routes and safe URL cleanup; no send');
})().catch(e=>{console.error(e);process.exitCode=1;});
