'use strict';

const a=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {makeHandler,qaConfig,keyHeaders}=require('../workers/booking-email/vercel-handler.cjs');
const {renderBookingEmail}=require('../workers/booking-email/templates.cjs');
const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002', C='00000000-0000-4000-8000-000000000003';
const ref='mjyrzssdsxojbbahaome',host='gooddiner-qa-fixture-alexs-projects-6caacd12.vercel.app',origin='https://'+host;
const secret='fixture-only-long-enough-secret-value';
const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'feat/booking-email-communications',VERCEL_PROJECT_ID:'prj_Em2AcB5QM9DLRHbcI8c8hVf0WVzS',VERCEL_URL:host,GD_BOOKING_MAIL_QA_ENABLED:'true',GD_BOOKING_MAIL_ENABLED:'false',GD_BOOKING_MAIL_QA_DB_URL:'https://'+ref+'.supabase.co',GD_BOOKING_MAIL_QA_PROJECT_REF:ref,GD_BOOKING_MAIL_QA_DB_KEY:'sb_secret_fixture_only',GD_BOOKING_MAIL_QA_RECIPIENTS:'qa@example.invalid',GD_BOOKING_MAIL_CRON_SECRET:secret,GD_BOOKING_MAIL_SMTP_USER:'fixture@example.invalid',GD_BOOKING_MAIL_SMTP_PASSWORD:'fictional-only'};
const row={id:'fixture',lease:'lease',restaurant:'Locale A (fittizio)',restaurant_id:A,booking_id:C,audience:'merchant',kind:'confirmed',booking_status:'confirmed',starts_at:'2026-12-10T18:00:00Z',party:2,email:'QA@example.invalid'};
let n=0;const ck=(x,y)=>{a.deepEqual(x,y);n++;};
async function invoke(override={},input=row,headers={}){
 const resp={status(s){this.s=s;return this;},json(x){this.body=x;return this;},setHeader(){}};
 const rpc=[],sent=[],created=[];
 const h=makeHandler({env:{...env,...override},fetchImpl:async(url,opt)=>{
   a.ok(url.startsWith(env.GD_BOOKING_MAIL_QA_DB_URL+'/rest/v1/rpc/'));a.equal(opt.redirect,'error');a.equal(opt.headers.apikey,'sb_secret_fixture_only');a.equal(opt.headers.Authorization,undefined);
   rpc.push(JSON.parse(opt.body));return {ok:true,json:async()=>url.endsWith('_claim')?input:true};
 },loadMailer:()=>({createTransport(opts){created.push(opts);return {async sendMail(m){sent.push(m);return {accepted:[m.to]};},close(){}};}})});
 await h({method:'POST',headers:{host,authorization:'Bearer '+secret,...headers}},resp);return {resp,rpc,sent,created};
}
(async()=>{
 for(const override of [{VERCEL_GIT_COMMIT_REF:'wrong'},{GD_BOOKING_MAIL_QA_DB_KEY:'fictional-db-key'},{VERCEL_ENV:'production'},{VERCEL_PROJECT_ID:''},{VERCEL_PROJECT_ID:'prj_wrong'},{VERCEL_URL:'buontavolo-fixture-team.vercel.app'},{VERCEL_URL:'gooddiner-qa-fixture-other-team.vercel.app'},{VERCEL_URL:'www.gooddiner.it'},{GD_BOOKING_MAIL_QA_ENABLED:'false'},{GD_BOOKING_MAIL_ENABLED:'true'},{GD_BOOKING_MAIL_QA_PROJECT_REF:'bbbbbbbbbbbbbbbbbbbb'},{GD_BOOKING_MAIL_QA_DB_URL:'https://ixczkhmvbjszgmlqznlk.supabase.co',GD_BOOKING_MAIL_QA_PROJECT_REF:'ixczkhmvbjszgmlqznlk'},{GD_BOOKING_MAIL_QA_RECIPIENTS:''},{GD_BOOKING_MAIL_QA_DB_KEY:''}]){
  const v=await invoke(override);ck([v.resp.s,v.rpc.length,v.sent.length,v.created.length],[503,0,0,0]);
 }
 ck((await invoke({},row,{authorization:'Bearer wrong'})).resp.s,401);
 ck((await invoke({},row,{host:'www.gooddiner.it'})).resp.s,503);
 const no=await invoke({}, {...row,email:'blocked@example.invalid'});
 ck([no.resp.body.result,no.sent.length,no.rpc[1].p_result],['failed',0,'failed']);
 const yes=await invoke();
 ck([yes.resp.body.result,yes.sent.length,yes.sent[0].subject.startsWith('[TEST] '),yes.sent[0].attachments[0].cid],['accepted',1,true,'gooddiner-booking-qa-logo']);
 ck(yes.sent[0].from,{name:'GoodDiner',address:'info@gooddiner.it'});
 ck(yes.sent[0].envelope,{from:'info@gooddiner.it',to:['qa@example.invalid']});
 ck(keyHeaders('sb_secret_fixture_only'),{apikey:'sb_secret_fixture_only'});
 ck(keyHeaders('sb_publishable_fixture'),null);
 const token=claims=>'x.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.x';
 const qaJwt=token({role:'service_role',ref});ck(keyHeaders(qaJwt),{apikey:qaJwt,Authorization:'Bearer '+qaJwt});
 ck(keyHeaders(token({role:'service_role',ref:'ixczkhmvbjszgmlqznlk'})),null);
 ck([yes.created[0].host,yes.created[0].port,yes.created[0].requireTLS],['smtp.mail.me.com',587,true]);
 for(const audience of ['merchant','customer']){
   const mail=renderBookingEmail({...row,audience},{qaOrigin:origin});
   const links=Array.from(mail.html.matchAll(/href="([^"]+)"/g),m=>new URL(m[1].replace(/&amp;/g,'&')));
   ck(links.every(u=>u.origin===origin&&u.pathname==='/booking-mail-qa.html'),true);
   ck(mail.text.includes('gooddiner.it'),false);ck(mail.html.includes('src="cid:gooddiner-booking-qa-logo"'),true);
   ck(links[0].searchParams.get('gd_venue'),audience==='merchant'?A:null);
   ck(links[0].searchParams.get('gd_booking_id'),audience==='customer'?C:null);
 }
 const official=fs.readFileSync('official.js','utf8');
 const start=official.indexOf('  function bookingAgendaRoute('),end=official.indexOf('  function restoreSelectedVenue(',start);
 a.ok(start>=0&&end>start);
 async function nav({requested,role='merchant',emailOK=true,loaded=true,owned=[A,B],where='app',pathname='/booking-mail-qa.html'}){
  const url=new URL(origin+pathname+'?gd_booking_agenda=1&gd_venue='+requested);
  let queries=[],messages=[],rewritten=[];
  const state={side:role,view:where,user:loaded?{id:'owner'}:null,selectedVenueId:B};
  const ctx=vm.createContext({state,URL,URLSearchParams,window:{location:url,history:{replaceState(...q){rewritten.push(q[2]);}},GoodDinerAuthUX:{emailConfirmed:u=>!!u&&emailOK}},verifiedOwnedVenues:()=>owned.map(id=>({id})),verifiedRestaurant:()=>({id:state.selectedVenueId}),openBookings:async(...q)=>queries.push(q),toast:m=>messages.push(m)});
  const route=vm.runInContext(official.slice(start,end)+';({ bookingAgendaVenue, handleBookingAgendaLink })',ctx);
  const target=route.bookingAgendaVenue();
  // loadAccount selects the permitted target after profile and ownership are known.
  if(loaded&&where!=='reset'){if(target)state.selectedVenueId=target.id;await route.handleBookingAgendaLink(target?.id);}
  return {queries,messages,rewritten};
 }
 ck((await nav({requested:A,loaded:false})).rewritten,[]);
 ck((await nav({requested:A})).queries,[[true,A,'']]);
 ck((await nav({requested:A})).rewritten,['/booking-mail-qa.html']);
 ck((await nav({requested:B})).queries,[[true,B,'']]);
 for(const args of [{requested:C},{requested:A,role:'customer',owned:[]},{requested:A,emailOK:false},{requested:A,owned:[B]},{requested:'bad'},{requested:A,where:'reset'}])
  ck((await nav(args)).queries,[]);
 async function customerNav({requested=C,role='customer',loaded=true,confirmed=true,owned=[C],changeAccount=false,reset=false}={}){
   const url=new URL(origin+'/booking-mail-qa.html?gd_booking_id='+requested);
   let opens=0,focused=[],messages=[],rewritten=[];
   const state={side:role,view:reset?'reset':'app',user:loaded?{id:'customer',email_confirmed_at:confirmed?'yes':null}:null,bookings:[]};
   const ctx=vm.createContext({state,accountLoadGeneration:1,URL,URLSearchParams,window:{location:url,history:{replaceState(...q){rewritten.push(q[2]);}},requestAnimationFrame:fn=>fn()},document:{getElementById:id=>({scrollIntoView(){},focus(){focused.push(id);}})},openBookings:async()=>{opens++;state.view='booking-customer';state.bookings=owned.map(id=>({id}));if(changeAccount)state.user={id:'other'};},render(){},toast:m=>messages.push(m)});
   const route=vm.runInContext(official.slice(official.indexOf('  function bookingCustomerRoute('),end)+';handleBookingCustomerLink',ctx);
   await route();return {opens,focused,messages,rewritten,tab:state.customerBookingTab};
 }
 ck((await customerNav()).focused,['booking-card-'+C]);
 ck((await customerNav()).tab,'history');
 ck((await customerNav()).rewritten,['/booking-mail-qa.html']);
 ck((await customerNav({loaded:false})).rewritten,[]);
 for(const args of [{role:'merchant'},{confirmed:false},{requested:'bad'},{requested:C+'&gd_booking_id='+A},{reset:true}])ck((await customerNav(args)).opens,0);
 for(const args of [{owned:[A]},{changeAccount:true}])ck((await customerNav(args)).focused,[]);
 a.ok(official.includes("await handleBookingAgendaLink(requestedAgendaVenue?.id)"));
 a.ok(official.includes("venueId&&venueId!==venue.id"));
 console.log('PASS '+n+' isolated preview, guard and multi-venue agenda checks; zero real sends');
})().catch(err=>{console.error(err);process.exit(1);});
