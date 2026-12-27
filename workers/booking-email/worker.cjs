'use strict';
const {renderBookingEmail}=require('./templates.cjs');
// Isolated processing contract. No transport, endpoint, schedule or credentials here.
// A caller must supply a separately authorized transport. One claim per run, no automatic retry.
async function processOne({rpc,send,render=renderBookingEmail}){
 if(typeof rpc!=='function'||typeof send!=='function'||typeof render!=='function')throw Error('Booking mail dependencies unavailable');
 const row=await rpc('gooddiner_booking_email_claim',{});
 if(!row)return {result:'empty'};
 const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
 if(!uuid.test(String(row.id||''))||!uuid.test(String(row.lease||'')))throw Error('Invalid booking mail lease');
 let result='failed',message;
 if(typeof row.email==='string'&&/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(row.email)&&!/[\r\n]/.test(row.email)){
  try{message=render(row);}catch{/* Nothing was sent. */}
 }
 if(message){
  result='uncertain';
  try{
   const info=await send({to:row.email,subject:message.subject,text:message.text,html:message.html,messageId:'<booking-'+row.id+'@gooddiner.it>'});
   const accepted=Array.isArray(info?.accepted)?info.accepted:[],rejected=Array.isArray(info?.rejected)?info.rejected:[];
   if(accepted.length===1&&accepted[0]===row.email&&rejected.length===0)result='accepted';
   else if(accepted.length===0&&rejected.length===1&&rejected[0]===row.email)result='failed';
  }catch(err){
   // Timeouts or unclassified errors can mean the server accepted the message.
   if(err?.code==='EAUTH'||err?.code==='EENVELOPE')result='failed';
  }
 }
 const ack=await rpc('gooddiner_booking_email_ack',{p_id:row.id,p_lease:row.lease,p_result:result});
 if(ack!==true)throw Error('Booking mail acknowledgement failed');
 return {result};
}
module.exports={processOne};
