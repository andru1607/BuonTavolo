'use strict';
const {renderBookingEmail}=require('./templates.cjs');
// One claim per run, no retry after an ambiguous SMTP result. The RPC owns the lease/budget.
async function processOne({rpc,send,render=renderBookingEmail}){
 const row=await rpc('gooddiner_booking_email_claim',{});
 if(!row)return {result:'empty'};
 let result='uncertain';
 try{
  if(typeof row.email!=='string'||! /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(row.email)||/[\r\n]/.test(row.email))throw Object.assign(Error('Invalid recipient'),{permanent:true});
  const message=render(row);
  const info=await send({to:row.email,subject:message.subject,text:message.text,html:message.html,messageId:'<booking-'+row.id+'@gooddiner.it>'});
  result=info?.accepted?.length===1?'accepted':info?.rejected?.length?'failed':'uncertain';
 }catch(err){
  // A definite validation/auth/envelope rejection can be labeled failed. Timeouts after DATA may have delivered.
  result=err?.permanent===true||err?.code==='EAUTH'||err?.code==='EENVELOPE'?'failed':'uncertain';
 }
 const ack=await rpc('gooddiner_booking_email_ack',{p_id:row.id,p_lease:row.lease,p_result:result});
 if(ack!==true)throw Error('Booking mail acknowledgement failed');
 return {result};
}
module.exports={processOne};
