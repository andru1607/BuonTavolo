'use strict';
// Disposable GitHub Actions Postgres only. The transport is a capture function,
// not SMTP. Never connect to a hosted database, network mailer or real account.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {processOne}=require('../workers/booking-email/worker.cjs');
const container=process.env.QA_PG_CONTAINER||'';
assert.match(container,/^[0-9a-f]{64}$/i,'disposable service container required');
assert.equal(process.env.GITHUB_ACTIONS,'true','isolated CI only');
function sql(query){
 return execFileSync('docker',['exec',container,'psql','-X','-qAt','-U','postgres','-d','gooddiner_mail_qa','-v','ON_ERROR_STOP=1','-c',query],{encoding:'utf8',timeout:15000}).trim();
}
assert.equal(sql("select current_database()"),'gooddiner_mail_qa');
assert.equal(sql("select count(*) from auth.users where email not like '%@example.invalid' or email is null"),'0');
assert.equal(sql("select count(*) from gd_private.booking_email_outbox where state='sending'"),'1');
assert.equal(sql("select count(*) from gd_private.booking_email_outbox where state='queued'"),'1');
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
let claims=0;
const rpc=async(method,p)=>{
 if(method==='gooddiner_booking_email_claim'){
  claims++;
  return JSON.parse(sql("set role service_role; select coalesce(public.gooddiner_booking_email_claim(),'null'::jsonb)::text"));
 }
 assert.equal(method,'gooddiner_booking_email_ack');
 assert.match(p.p_id,uuid);assert.match(p.p_lease,uuid);
 assert.ok(['accepted','failed','uncertain'].includes(p.p_result));
 return sql("set role service_role; select public.gooddiner_booking_email_ack('"+p.p_id+"'::uuid,'"+p.p_lease+"'::uuid,'"+p.p_result+"')")==='t';
};
const captures=[];
const send=async message=>{
 assert.ok(['customer@example.invalid','merchant@example.invalid'].includes(message.to));
 assert.match(message.subject,/GoodDiner/);
 assert.match(message.messageId,/^<booking-[0-9a-f-]+@gooddiner\.it>$/);
 assert.match(message.text,/Fixture A/);
 assert.match(message.text,message.to.startsWith('customer')?/gd_booking_id=30000000-0000-4000-8000-000000000007|gd_booking_id=30000000-0000-4000-8000-000000000010/:/gd_venue=20000000-0000-4000-8000-000000000001/);
 captures.push(message);
 return {accepted:[message.to],rejected:[]};
};
(async()=>{
 assert.deepEqual(await processOne({rpc,send}),{result:'empty'});
 assert.equal(captures.length,0,'daily cap must prevent processing');
 // Changes are limited to the disposable fixture database.
 sql("update gd_private.booking_email_settings set daily_limit=30 where singleton");
 assert.equal(sql("select public.gooddiner_booking_email_ack(id,lease,'uncertain') from gd_private.booking_email_outbox where state='sending'"),'t');
 assert.deepEqual(await processOne({rpc,send}),{result:'accepted'});
 assert.equal(captures.length,1);
 assert.deepEqual(await processOne({rpc,send}),{result:'empty'});
 assert.equal(sql("select count(*) from gd_private.booking_email_outbox where state='accepted'"),'1');
 sql("insert into gd_private.bookings(id,restaurant_id,customer_id,source,status,starts_at,party) values ('30000000-0000-4000-8000-000000000010','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','online','confirmed',now()+interval '3 hours',2)");
 const before=captures.length;
 const uncertain=async message=>{await send(message);throw Error('synthetic ambiguous transport result');};
 assert.deepEqual(await processOne({rpc,send:uncertain}),{result:'uncertain'});
 assert.deepEqual(await processOne({rpc,send}),{result:'accepted'});
 assert.deepEqual(await processOne({rpc,send}),{result:'empty'});
 assert.equal(captures.length,before+2);
 assert.notEqual(captures[before].to,captures[before+1].to);
 assert.notEqual(captures[before].messageId,captures[before+1].messageId);
 assert.equal(sql("select count(*) from gd_private.booking_email_outbox where booking_id='30000000-0000-4000-8000-000000000010' and state in ('accepted','uncertain')"),'2');
 assert.equal(claims,6);
 console.log('PASS real disposable PostgreSQL queue + actual worker + renderer + acknowledgement; three captured synthetic messages, no SMTP, no retries');
})().catch(err=>{console.error(err.message);process.exitCode=1;});
