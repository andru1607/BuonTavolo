'use strict';
const assert=require('node:assert/strict');
const {renderBookingEmail}=require('../workers/booking-email/templates.cjs');
const row={audience:'customer',kind:'confirmed',booking_status:'confirmed',restaurant:'Locale <test>',restaurant_id:'00000000-0000-4000-8000-000000000003',booking_id:'00000000-0000-4000-8000-000000000004',starts_at:'2026-12-10T18:00:00Z',party:2};
let checks=0;
for(const audience of ['customer','merchant'])for(const kind of ['pending','confirmed','modified','cancelled','rejected','expired','reminder']){
 if(audience==='merchant'&&kind==='reminder')continue;
 const output=renderBookingEmail({...row,audience,kind});
 assert.match(output.html,/Locale &lt;test&gt;/);
 assert.ok(!output.html.includes('Locale <test>'));
 assert.match(output.text,/19:00/);
 assert.match(output.subject,/GoodDiner/);
 assert.match(output.text,audience==='customer'?/gd_booking_id=00000000-0000-4000-8000-000000000004/:/gd_venue=00000000-0000-4000-8000-000000000003/);
 checks++;
}
for(const starts_at of [null,undefined,0,'','2026-12-10','2026-12-10T18:00:00','not a date','2026-99-99T18:00:00Z']){
 assert.throws(()=>renderBookingEmail({...row,starts_at}));
 checks++;
}
for(const starts_at of ['2026-12-10T19:00:00+01:00','2026-12-10T18:00:00.123456Z']){
 assert.match(renderBookingEmail({...row,starts_at}).text,/19:00/);
 checks++;
}
const summer=renderBookingEmail({...row,starts_at:'2026-07-10T18:00:00Z'});
assert.match(summer.text,/20:00/); checks++;
const qa=renderBookingEmail(row,{qaOrigin:'https://fixture.vercel.app'});
assert.match(qa.text,/https:\/\/fixture\.vercel\.app\/booking-mail-qa\.html/);
assert.match(qa.html,/cid:gooddiner-booking-qa-logo/);
assert.ok(!qa.html.includes('https://www.gooddiner.it/'));checks++;
for(const invalid of [{...row,kind:'bad'},{...row,audience:'merchant',kind:'reminder'},{...row,party:0},{...row,booking_id:null},{...row,booking_id:'https://invalid.example'}]){
 assert.throws(()=>renderBookingEmail(invalid));checks++;
}
console.log('PASS '+checks+' pure booking email renderer checks; no transport or live data');
