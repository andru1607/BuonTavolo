'use strict';
const assert=require('node:assert/strict');
const {processOne}=require('../workers/booking-email/worker.cjs');
const row={id:'00000000-0000-4000-8000-000000000001',lease:'00000000-0000-4000-8000-000000000002',audience:'customer',kind:'confirmed',booking_status:'confirmed',restaurant:'Fixture',restaurant_id:'00000000-0000-4000-8000-000000000003',booking_id:'00000000-0000-4000-8000-000000000004',starts_at:'2026-12-10T18:00:00Z',party:2,email:'qa@example.invalid'};
(async()=>{
 const scenarios=[
  ['empty',null,{},'empty',0],
  ['accepted',row,{accepted:[row.email],rejected:[]},'accepted',1],
  ['rejected',row,{accepted:[],rejected:[row.email]},'failed',1],
  ['wrongRecipient',row,{accepted:['other@example.invalid']},'uncertain',1],
  ['mixed',row,{accepted:[row.email],rejected:['other@example.invalid']},'uncertain',1],
  ['missingReceipt',row,{},'uncertain',1],
  ['timeout',row,Error('fixture timeout'),'uncertain',1],
  ['auth',row,Object.assign(Error('fixture auth'),{code:'EAUTH'}),'failed',1],
  ['envelope',row,Object.assign(Error('fixture envelope'),{code:'EENVELOPE'}),'failed',1],
  ['invalidEmail',{...row,email:'bad\r\n'}, {},'failed',0],
  ['invalidDate',{...row,starts_at:null},{},'failed',0],
  ['invalidLease',{...row,lease:'invalid'},{},'throw',0],
  ['ackLost',row,{accepted:[row.email]},'throw',1]
 ];
 for(const [name,claimed,response,expected,count] of scenarios){
  const calls=[],messages=[];
  const rpc=async(method,p)=>{calls.push({method,p});return method.endsWith('_claim')?claimed:name!=='ackLost';};
  const send=async msg=>{messages.push(msg);if(response instanceof Error)throw response;return response;};
  if(expected==='throw')await assert.rejects(processOne({rpc,send}),name==='invalidLease'?/Invalid booking mail lease/:/acknowledgement failed/);
  else assert.deepEqual(await processOne({rpc,send}),{result:expected},name);
  assert.equal(messages.length,count,name);
  assert.equal(calls.length,['empty','invalidLease'].includes(name)?1:2,name);
  if(count){assert.equal(messages[0].to,row.email);assert.equal(messages[0].messageId,'<booking-'+row.id+'@gooddiner.it>');}
  if(expected!=='throw'&&expected!=='empty')assert.deepEqual(calls[1].p,{p_id:row.id,p_lease:row.lease,p_result:expected});
 }
 let claims=0;await assert.rejects(processOne({rpc:async()=>{claims++;}}),/dependencies unavailable/);assert.equal(claims,0);
 console.log('PASS 14 synthetic booking mail processing cases; no real transport');
})().catch(err=>{console.error(err.message);process.exitCode=1;});
