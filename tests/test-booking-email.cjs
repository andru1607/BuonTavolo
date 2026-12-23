'use strict';
const assert=require('node:assert/strict');
const {renderBookingEmail}=require('../workers/booking-email/templates.cjs');
const {processOne}=require('../workers/booking-email/worker.cjs');
const row={id:'a',lease:'b',audience:'customer',kind:'confirmed',booking_status:'confirmed',restaurant:'Locale <test>',restaurant_id:'00000000-0000-4000-8000-000000000003',booking_id:'00000000-0000-4000-8000-000000000004',starts_at:'2026-12-10T18:00:00Z',party:2,email:'qa@example.invalid'};
(async()=>{
 let n=0;
 for(const audience of ['customer','merchant'])for(const kind of ['pending','confirmed','modified','cancelled','rejected','expired','reminder']){
   if(audience==='merchant'&&kind==='reminder')continue;
   const o=renderBookingEmail({...row,audience,kind});
   assert.match(o.html,/Locale &lt;test&gt;/);
   assert.match(o.html,/https:\/\/www\.gooddiner\.it\/icons\/icon-180\.png/);
   assert.match(o.text,/19:00/);
   assert.ok(!o.html.includes('Locale <test>'));
   if(audience==='customer')assert.match(o.text,/gd_booking_id=00000000-0000-4000-8000-000000000004/);
   n++;
 }
 for(const invalid of [{...row,kind:'bad'},{...row,audience:'merchant',kind:'reminder'},{...row,party:0},{...row,booking_id:null},{...row,booking_id:'https://evil.invalid'}]){
   assert.throws(()=>renderBookingEmail(invalid));n++;
 }
 for(const scenario of ['empty','accepted','failed','uncertain','invalid','auth','ackLost']){
   const calls=[];let sent=0;
   const rpc=async(name,p)=>{calls.push({name,p});return name.endsWith('_claim')?(scenario==='empty'?null:scenario==='invalid'?{...row,email:'bad\r\n'}:row):scenario!=='ackLost';};
   const send=async()=>{sent++;if(scenario==='auth')throw Object.assign(Error('auth'),{code:'EAUTH'});if(scenario==='uncertain')throw Error('timeout');return scenario==='failed'?{accepted:[],rejected:['x']}:{accepted:['x']};};
   if(scenario==='ackLost')await assert.rejects(processOne({rpc,send}),/acknowledgement failed/);
   else assert.equal((await processOne({rpc,send})).result,{empty:'empty',accepted:'accepted',failed:'failed',uncertain:'uncertain',invalid:'failed',auth:'failed'}[scenario]);
   assert.equal(calls.length,scenario==='empty'?1:2);
   assert.equal(sent,['empty','invalid'].includes(scenario)?0:1);
   n++;
 }
 console.log('PASS '+n+' booking mail template/worker checks; zero real sends');
})().catch(err=>{console.error(err.message);process.exitCode=1;});
