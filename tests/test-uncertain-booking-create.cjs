'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const source=fs.readFileSync('official.js','utf8');
const a=source.indexOf('  async function recoverUncertainBookingCreate('),b=source.indexOf('  const bookingInstant=',a);
assert.ok(a>=0&&b>a);
const harness=new Function(source.slice(a,b)+`
 let accountLoadGeneration=1;
 const state={user:{id:'customer-a'},side:'customer',view:'booking-customer',bookingVenue:{id:'venue-a'},bookingDraft:{party:2},bookingSlots:[{starts_at:'fixture'}],customerBookingTab:'discover'};
 const messages=[],renders=[],calls=[];let resolve;
 const render=()=>renders.push(state.customerBookingTab),toast=m=>messages.push(m);
 const openBookings=()=>new Promise((yes,no)=>{calls.push('read-only history');resolve={yes,no}});
 return {state,messages,renders,calls,recover:recoverUncertainBookingCreate,settle:ok=>ok?resolve.yes():resolve.no(Error('offline')),swap:()=>{accountLoadGeneration++;state.user={id:'customer-b'};state.view='app';state.customerBookingTab='discover';}};
`);
(async()=>{
 const h=harness(),p=h.recover('customer-a',1,'venue-a');assert.equal(h.state.bookingVenue,null);assert.equal(h.state.customerBookingTab,'history');assert.deepEqual(h.calls,['read-only history']);h.settle(true);assert.equal(await p,true);assert.match(h.messages[0],/Non inviare di nuovo/);
 const offline=harness(),q=offline.recover('customer-a',1,'venue-a');offline.settle(false);await q;assert.ok(offline.state.bookingHistoryUnavailable&&offline.state.bookingPartial);assert.equal(offline.state.bookingVenue,null);assert.match(offline.messages[0],/premi Aggiorna/);
 const stale=harness(),r=stale.recover('customer-a',1,'venue-a');stale.swap();stale.settle(true);assert.equal(await r,false);assert.equal(stale.state.view,'app');assert.equal(stale.messages.length,0);
 const wrong=harness();assert.equal(await wrong.recover('customer-a',1,'venue-b'),false);assert.equal(wrong.calls.length,0);
 assert.match(source,/await recoverUncertainBookingCreate\(submitUid,submitGeneration,o\.id\);return;/);
 console.log('PASS uncertain booking outcome: history-only, offline fail-closed, stale-session suppression, no repeat submission');
})().catch(e=>{console.error(e);process.exitCode=1;});
