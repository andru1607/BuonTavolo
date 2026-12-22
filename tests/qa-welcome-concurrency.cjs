/* Independent real PostgreSQL sessions; disposable fixture only. No hosted credentials. */
'use strict';
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const container=process.env.QA_PG_CONTAINER;
if(!/^[a-f0-9]{12,64}$/.test(container||''))throw Error('Missing isolated PostgreSQL container');
const uid=n=>'10000000-0000-4000-8000-00000000000'+n;
const sid=n=>'20000000-0000-4000-8000-00000000000'+n;
const venue='30000000-0000-4000-8000-000000000001';
const v1='40000000-0000-4000-8000-000000000011',v2='40000000-0000-4000-8000-000000000012';
const review1='50000000-0000-4000-8000-000000000011',review2='50000000-0000-4000-8000-000000000012';
function query(sql){
 return new Promise((resolve,reject)=>{
  const child=spawn('docker',['exec','-i',container,'psql','-X','-Atq','-U','postgres','-d','gooddiner_welcome_qa','-v','ON_ERROR_STOP=1'],{stdio:['pipe','pipe','pipe']});
  let stdout='',stderr='';const timer=setTimeout(()=>{child.kill('SIGKILL');reject(Error('fixture query timeout'));},15000);
  child.stdout.on('data',x=>stdout+=x);child.stderr.on('data',x=>stderr+=x);child.on('error',e=>{clearTimeout(timer);reject(e);});
  child.on('close',code=>{clearTimeout(timer);resolve({ok:code===0,stdout:stdout.trim(),stderr});});
  child.stdin.on('error',()=>{});child.stdin.end(sql);
 });
}
const as=(n,sql)=>"set role authenticated; do $$begin perform set_config('request.jwt.claim.sub','"+uid(n)+"',false);perform set_config('request.jwt.claim.session_id','"+sid(n)+"',false);end$$;\n"+sql;
async function ok(sql){const r=await query(sql);if(!r.ok)throw Error('fixture SQL failed: '+r.stderr.slice(0,600));return r.stdout;}
let passed=0;
function check(condition,label){assert.ok(condition,label);passed++;console.log('PASS '+label);}
(async()=>{
 check(await ok("select current_database()")==='gooddiner_welcome_qa','isolated database identity');
 await ok("update gd_private.welcome_program set enabled=true,starts_at=now()-interval '60 days';");
 await ok(as(1,"select public.gooddiner_welcome_offer_qa('"+venue+"',true,true);"));
 const campaign=JSON.parse(await ok(as(1,"select public.gooddiner_welcome_campaign_qa('"+venue+"',false);")));
 assert.match(campaign.token,/^[a-f0-9]{64}$/);
 await ok("update gd_private.welcome_qr_campaigns set issued_at=now()-interval '31 days';\n"+
 "insert into auth.users(id,created_at,email_confirmed_at,raw_user_meta_data) values('"+uid(4)+"',now()-interval '30 days',now()-interval '29 days',jsonb_build_object('gd_marketing_restaurant','"+venue+"','gd_marketing_channel','flyer','gd_welcome_campaign','"+campaign.token+"'));\n"+
 "insert into auth.sessions values('"+sid(4)+"','"+uid(4)+"',null); insert into public.profiles values('"+uid(4)+"','customer'); insert into gd_private.review_eligibility values('"+uid(4)+"',now()-interval '29 days',now()-interval '29 days');");
 check(JSON.parse(await ok(as(4,"select public.gooddiner_welcome_progress_qa();"))).threshold===5,'QR enrolled via actual insert trigger');
 await ok("select public.qa_welcome_visit(4,1,now()-interval '7 days'+n*interval '1 hour') from generate_series(1,4)n;");
 await ok("insert into public.visits values('"+v1+"','"+uid(4)+"','"+venue+"',now()-interval '6 days',(now()-interval '6 days')::date,'confirmed'),('"+v2+"','"+uid(4)+"','"+venue+"',now()-interval '5 days',(now()-interval '5 days')::date,'confirmed');"+
 "insert into public.reviews values('"+review1+"','"+v1+"','"+uid(4)+"','"+venue+"','"+uid(1)+"',9,'pending',null),('"+review2+"','"+v2+"','"+uid(4)+"','"+venue+"','"+uid(1)+"',9,'pending',null);");
 const publish=id=>"begin;update public.reviews set status='published',published_at=now() where id='"+id+"';select pg_sleep(.25);commit;";
 const p=await Promise.all([query(publish(review1)),query(publish(review2))]);
 check(p.every(x=>x.ok),'parallel review publication succeeds');
 check(await ok("select count(*) from gd_private.welcome_awards where customer_id='"+uid(4)+"';")==='1','parallel publication issues exactly one welcome award');
 check(await ok("select count(*) from gd_private.welcome_award_visits;")==='5','parallel publication consumes five unique proofs');
 const aid=await ok("select id from gd_private.welcome_awards where customer_id='"+uid(4)+"';");assert.match(aid,/^[a-f0-9-]{36}$/);
 const claim=as(4,"select public.gooddiner_welcome_claim_qa('"+aid+"','"+venue+"');");
 const claims=await Promise.all([query(claim),query(claim)]);
 check(claims.every(x=>x.ok),'parallel activation is idempotent');
 const codes=claims.map(x=>JSON.parse(x.stdout).code);assert.match(codes[0],/^GDW-[A-F0-9]{32}$/);
 check(codes[0]===codes[1],'one code returned by both requests');
 const redeem=v=>as(1,"select public.gooddiner_welcome_redeem_qa('"+venue+"','"+v+"','"+codes[0]+"');");
 const old=await query(redeem(v1));
 check(!old.ok&&old.stderr.includes('WELCOME_UNAVAILABLE'),'cannot redeem on original or earlier visit');
 const late1='40000000-0000-4000-8000-000000000021',late2='40000000-0000-4000-8000-000000000022';
 await ok("insert into public.visits values('"+late1+"','"+uid(4)+"','"+venue+"',clock_timestamp(),(now() at time zone 'Europe/Rome')::date,'confirmed'),('"+late2+"','"+uid(4)+"','"+venue+"',clock_timestamp(),(now() at time zone 'Europe/Rome')::date,'confirmed');");
 const redemptions=await Promise.all([query(redeem(late1)),query(redeem(late2))]);
 check(redemptions.filter(x=>x.ok).length===1&&redemptions.filter(x=>!x.ok&&x.stderr.includes('WELCOME_UNAVAILABLE')).length===1,'parallel redemption: exactly one accepted, one refused');
 check(await ok("select count(*) from gd_private.welcome_awards where redeemed_at is not null;")==='1','one recorded redemption');
 check(JSON.parse(await ok(as(4,"select public.gooddiner_welcome_progress_qa();"))).positive===0,'extra old review does not carry into new visit cycle');
 // New visits occur after verified maturity; fixture timestamp is the actual statement time.
 for(let i=0;i<10;i++){
  await ok("with v as (insert into public.visits values(gen_random_uuid(),'"+uid(4)+"','"+venue+"',now(),(now() at time zone 'Europe/Rome')::date,'confirmed') returning id,checked_in_at) insert into public.reviews select gen_random_uuid(),id,'"+uid(4)+"','"+venue+"','"+uid(1)+"',9,'published',checked_in_at from v;");
  if(i===8)check(await ok("select count(*) from gd_private.welcome_awards;")==='1','nine new positives cannot issue second award');
 }
 check(await ok("select count(*) from gd_private.welcome_awards where threshold=10 and cycle_no=2;")==='1','tenth new positive issues ordinary reward');
 check(await ok("select count(*) from gd_private.welcome_award_visits;")==='15','no visit counted in both awards');
 const ordinary=await ok("select id from gd_private.welcome_awards where cycle_no=2;");assert.match(ordinary,/^[a-f0-9-]{36}$/);
 // Move the fixture maturity to test expiration without changing the runner clock.
 await ok("update gd_private.welcome_awards set matured_at=now()-interval '61 days',expires_at=now()-interval '1 day' where id='"+ordinary+"';");
 const expired=await query(as(4,"select public.gooddiner_welcome_claim_qa('"+ordinary+"','"+venue+"');"));
 check(!expired.ok&&expired.stderr.includes('WELCOME_UNAVAILABLE'),'expired award cannot activate');
 const progress=JSON.parse(await ok(as(4,"select public.gooddiner_welcome_progress_qa();")));
 check(progress.awards.some(a=>a.id===ordinary&&a.status==='expired'&&a.code===null),'expired award shown without redemption code');
 check(await ok("select count(*) from public.vouchers where status='available';")==='1','legacy voucher remains unchanged');

 // Use the very same client adapter intended for app slots, against real PostgreSQL fixture RPCs.
 const {createClient}=require('../client/candidates/welcome-reward-runtime.js');
 let who=1,epoch=1;
 const scoped=createClient({context:()=>({id:uid(who),epoch,role:who===1?'merchant':'customer',venue:who===1?venue:null}),rpc:async(name,args)=>{
  const allowed={gooddiner_welcome_marketing_qa:['p_venue'],gooddiner_welcome_reprint_qa:['p_venue','p_token'],gooddiner_welcome_progress_qa:[]};
  const fields=allowed[name];assert.ok(fields&&Object.keys(args).length===fields.length&&fields.every(k=>Object.hasOwn(args,k)));
  const vals=fields.map(k=>{assert.match(args[k],k==='p_token'?/^[a-f0-9]{64}$/:/^[a-f0-9-]{36}$/);return "'"+args[k]+"'";});
  const result=await query(as(who,"select public."+name+"("+vals.join(",")+");"));
  return result.ok?{data:JSON.parse(result.stdout),error:null}:{data:null,error:{message:'fixture denied'}};
 }});
 check((await scoped.marketing()).campaign_id===campaign.campaign_id,'app adapter receives actual owner-scoped campaign');
 const link=require('../client/candidates/welcome-qr-attribution.js').makeLink(venue,campaign.token);
 check((await scoped.reprint(link)).campaign_id===campaign.campaign_id,'app adapter validates reprint without token rotation');
 who=4;epoch++;const verifiedProgress=await scoped.progress();
 check(verifiedProgress.available&&verifiedProgress.threshold===10&&verifiedProgress.awards.length===2,'app adapter validates actual customer wallet receipt');


 // Fill 498 genuine fixture signup proofs; no fake counter mutation.
 const venueB='30000000-0000-4000-8000-000000000002';
 await ok(as(2,"select public.gooddiner_welcome_offer_qa('"+venueB+"',true,true);"));
 const campaignB=JSON.parse(await ok(as(2,"select public.gooddiner_welcome_campaign_qa('"+venueB+"',false);")));
 check(await ok("select allocated_slots from gd_private.welcome_program;")==='1','only first confirmed QR customer occupied one slot');
 const meta=(v,t)=>"jsonb_build_object('gd_marketing_restaurant','"+v+"','gd_marketing_channel','flyer','gd_welcome_campaign','"+t+"')";
 await ok("insert into auth.users(id,created_at,email_confirmed_at,raw_user_meta_data) select gen_random_uuid(),clock_timestamp(),clock_timestamp(),"+meta(venue,campaign.token)+" from generate_series(1,498);");
 check(await ok("select allocated_slots from gd_private.welcome_program;")==='499','499 global slots assigned by real signup triggers');
 const finalA='60000000-0000-4000-8000-000000000001',finalB='60000000-0000-4000-8000-000000000002',finalC='60000000-0000-4000-8000-000000000003';
 await ok("insert into auth.users(id,created_at,email_confirmed_at,raw_user_meta_data) values('"+finalA+"',clock_timestamp(),null,"+meta(venue,campaign.token)+"),('"+finalB+"',clock_timestamp(),null,"+meta(venueB,campaignB.token)+");");
 check(await ok("select allocated_slots from gd_private.welcome_program;")==='499','pending signups do not consume remaining place');
 const confirm=id=>"begin;update auth.users set email_confirmed_at=clock_timestamp() where id='"+id+"';select pg_sleep(.25);commit;";
 const confirmations=await Promise.all([query(confirm(finalA)),query(confirm(finalB))]);
 check(confirmations.every(r=>r.ok),'both concurrent email confirmations succeed across venues');
 check(await ok("select allocated_slots from gd_private.welcome_program;")==='500','global cap exactly 500');
 check(await ok("select count(*) from gd_private.welcome_qr_signup_proof where user_id in ('"+finalA+"','"+finalB+"') and slot_number=500;")==='1','only one concurrent signup receives final promotional slot');
 const winner=await ok("select user_id from gd_private.welcome_qr_signup_proof where slot_number=500;");assert.match(winner,/^[a-f0-9-]{36}$/);
 const loser=winner===finalA?finalB:finalA;
 await ok("insert into public.profiles values('"+winner+"','customer'),('"+loser+"','customer');insert into gd_private.review_eligibility values('"+winner+"',now(),now()),('"+loser+"',now(),now());");
 check(await ok("select gd_private.welcome_enroll('"+winner+"');select welcome_available from gd_private.welcome_accounts where customer_id='"+winner+"';")==='t\nt','500th customer retains five-visit eligibility');
 check(await ok("select gd_private.welcome_enroll('"+loser+"');select welcome_available from gd_private.welcome_accounts where customer_id='"+loser+"';")==='t\nf','501st customer remains ordinary program');
 check(JSON.parse(await ok(as(1,"select public.gooddiner_welcome_marketing_qa('"+venue+"');"))).slots_remaining===0,'merchant sees exhausted global promotion');
 const noPrint=await query(as(1,"select public.gooddiner_welcome_reprint_qa('"+venue+"','"+campaign.token+"');"));
 check(!noPrint.ok&&noPrint.stderr.includes('WELCOME_QUOTA_FULL'),'no new promotional export after exhaustion');
 await ok("delete from gd_private.review_eligibility where customer_id='"+winner+"';delete from public.profiles where id='"+winner+"';delete from auth.users where id='"+winner+"';");
 await ok("insert into auth.users(id,created_at,email_confirmed_at,raw_user_meta_data) values('"+finalC+"',clock_timestamp(),clock_timestamp(),"+meta(venueB,campaignB.token)+");");
 check(await ok("select allocated_slots from gd_private.welcome_program;")==='500','deleted account does not reopen quota');
 check(await ok("select slot_number is null from gd_private.welcome_qr_signup_proof where user_id='"+finalC+"';")==='t','later QR signup succeeds without bonus');
 check(await ok("select count(*) from gd_private.welcome_qr_signup_proof where slot_number is not null;")==='499','deleted proof removed, global allocation retained');

 console.log('WELCOME_CONCURRENCY_PASS '+passed+' actual separate-session assertions; database discarded by CI');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
