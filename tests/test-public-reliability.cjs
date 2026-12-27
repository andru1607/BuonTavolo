'use strict';
const fs=require('node:fs'),path=require('node:path');
async function run(source){
 const passed=[],check=(v,m)=>{if(!v)throw Error(m);passed.push(m)};
 const extract=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);if(i<0||j<=i)throw Error('Missing '+a);return source.slice(i,j);};
 const notice=extract('  let noticeRequest=0;','  function activityNoticeAction(');
 const noticeHarness=new Function('code',`
 let accountLoadGeneration=1,venueScopeGeneration=1;
 const readWithDeadline=task=>task();
 const state={user:{id:'a'},side:'customer',activityNotices:{items:[{key:'old'}]},bookingNotices:{items:[]},noticeRefreshAt:42};
 const requests=[],sb={},badges=[];
 const activityNoticeRPC=(action,keys)=>new Promise(resolve=>requests.push({type:'activity',action,keys,resolve}));
 const scheduleRPC=action=>new Promise(resolve=>requests.push({type:'booking',action,resolve}));
 const updateNoticeBadge=()=>badges.push(1),renders=[],render=()=>renders.push(1);
 const invoke=eval('(function(){'+code+';return refreshNoticeCenter;})()');
 return {state,requests,badges,renders,invoke,bump:()=>accountLoadGeneration++,bumpScope:()=>venueScopeGeneration++};
 `);
 const n=noticeHarness(notice),older=n.invoke(),newer=n.invoke();
 n.requests[2].resolve({items:[{key:'new'}],unread:1});n.requests[3].resolve({items:[],unread:0});check(await newer===true,'latest notifications loaded');
 n.requests[0].resolve({items:[{key:'stale'}],unread:9});n.requests[1].resolve({items:[],unread:9});await older;
 check(n.state.activityNotices.items[0].key==='new'&&n.badges.length===1,'old refresh cannot overwrite badge');
 const last=n.state.noticeRefreshAt,partial=n.invoke();n.requests[4].resolve(null);n.requests[5].resolve({items:[{key:'fresh'}]});
 check(await partial===false&&n.state.noticePartial&&n.state.noticeRefreshAt===last&&n.state.activityNotices.items[0].key==='new','partial outage retains existing activity and last complete timestamp');
 check(n.state.bookingNotices.items[0].key==='fresh','healthy stream updates independently');
 const malformed=n.invoke();n.requests[6].resolve({items:[null]});n.requests[7].resolve({items:[],reminders:{invalid:true}});
 check(await malformed===false&&n.state.noticePartial&&n.state.bookingNotices.items[0].key==='fresh'&&n.state.activityNotices.items[0].key==='new','malformed notices preserve both previous streams');
 const mark=n.invoke(true);check(n.requests[8].action==='read'&&n.requests[9].action==='notices_read','mark read uses existing RPCs');
 n.bump();n.requests[8].resolve({items:[]});n.requests[9].resolve({});await mark;
 check(n.requests.length===10&&n.state.activityNotices.items[0].key==='new','session change prevents follow-up notification RPC and update');
 n.state.view='booking-notices';const visible=n.invoke();n.requests[10].resolve({items:[]});n.requests[11].resolve({items:[]});await visible;check(n.renders.length===1,'open notification screen refreshes along with badge');const unchanged=n.invoke();n.requests[12].resolve({items:[]});n.requests[13].resolve({items:[]});await unchanged;check(n.renders.length===1,'unchanged notifications do not replace the open screen');n.state.busy=true;const busyRefresh=n.invoke();n.requests[14].resolve({items:[{key:'busy'}]});n.requests[15].resolve({items:[]});await busyRefresh;check(n.renders.length===1,'background refresh does not interrupt busy operation');
 const scopedNotice=noticeHarness(notice);scopedNotice.state.side='merchant';const staleVenue=scopedNotice.invoke();scopedNotice.bumpScope();scopedNotice.requests[0].resolve({items:[{key:'foreign'}]});scopedNotice.requests[1].resolve({items:[]});await staleVenue;check(scopedNotice.state.activityNotices.items[0].key==='old'&&!scopedNotice.badges.length,'notice response ignored after venue generation change');
 {
 const routes=extract('  function activityNoticeAction(','  function activityNoticePanel(');
 const routeState={side:'customer'},route=new Function('state',routes+'return activityNoticeAction;')(routeState);
 check(route('venue_reply')[0]==='customer-written-reviews','reply opens written reviews');
 check(route('venue_review_published')[0]==='customer-written-reviews','published review opens written reviews');
 check(route('reward_earned')[0]==='customer-wallet','reward opens wallet');
 check(route('pass_unlocked')[0]==='collection-open','pass opens collection');
 check(route('presence_request')===null&&route('constructor')===null,'foreign and unknown destinations suppressed');
 routeState.side='merchant';
 check(route('presence_request')[0]==='merchant-checkins','presence opens check-in queue');
 check(route('venue_review_received')[0]==='venue-merchant-reviews','merchant opens restaurant reviews');
 check(route('reward_earned')===null&&route('guest_review')===null,'merchant cannot open customer destinations');
 const open=extract('  async function openNoticeBooking(','  function bookingNoticeView(');
 const openHarness=new Function('code',`
 let accountLoadGeneration=1,venueScopeGeneration=1,venue={id:'v1'};
 const readWithDeadline=task=>task();
 const state={user:{id:'u1'},side:'merchant',view:'booking-notices',bookings:[],bookingAgendaStatus:'confirmed',bookingAgendaSearch:'old',bookingAgendaPanel:'service'};
 const calls=[],messages=[],focus=[],busyCalls=[];
 const verifiedRestaurant=()=>venue,bookingRPC=(action,payload)=>new Promise(resolve=>calls.push({action,payload,resolve})),toast=m=>messages.push(m),busy=b=>busyCalls.push(b);
 const bookingArchived=b=>Date.parse(b.starts_at)<Date.now()-86400000,romeDay=d=>d.toISOString().slice(0,10),render=()=>{};
 let fail=false;
 const openBookings=async merchant=>{if(fail)throw Error('offline');state.view=merchant?'booking-merchant':'booking-customer';};
 const document={getElementById:id=>({focus:()=>focus.push(id),scrollIntoView:()=>{}})};
 const invoke=eval('(function(){'+code+';return openNoticeBooking;})()');
 return {state,calls,messages,focus,busyCalls,invoke,venue:id=>{venue={id}},fail:()=>{fail=true},bump:()=>accountLoadGeneration++,bumpScope:()=>venueScopeGeneration++};
 `);
 const b={id:'b1',restaurant_id:'v1',starts_at:new Date(Date.now()-172800000).toISOString()};
 const h=openHarness(open),p=h.invoke('b1');check(h.calls[0].payload.restaurant_id==='v1','booking lookup scoped to selected venue');h.calls[0].resolve([b]);await p;
 check(h.state.bookingAgendaPanel==='archive'&&h.state.bookings[0].id==='b1'&&h.focus[0]==='booking-card-b1','archived booking opens and receives focus');
 const f=openHarness(open),wrong=f.invoke('b1');f.calls[0].resolve([null,{...b,restaurant_id:'v2'}]);await wrong;check(f.state.view==='booking-notices'&&!f.state.bookings.length&&f.messages.length===1,'wrong venue booking rejected');
 const z=openHarness(open),stale=z.invoke('b1');z.venue('v2');z.calls[0].resolve([b]);await stale;check(!z.state.bookings.length&&!z.focus.length,'venue change suppresses pending navigation');
 const g=openHarness(open),switched=g.invoke('b1');g.bump();g.calls[0].resolve([b]);await switched;check(!g.state.bookings.length&&!g.focus.length,'session change suppresses pending navigation');
 const o=openHarness(open);o.fail();const offline=o.invoke('b1');o.calls[0].resolve([b]);try{await offline}catch{}check(o.state.bookingAgendaPanel==='service'&&o.state.bookingAgendaStatus==='confirmed'&&o.state.bookingAgendaSearch==='old','failed agenda load preserves filters');
 const dup=openHarness(open),duplicate=dup.invoke('b1');dup.calls[0].resolve([b,b]);await duplicate;check(!dup.state.bookings.length&&!dup.focus.length&&dup.messages.length===1,'ambiguous booking response not opened');
 const race=openHarness(open),first=race.invoke('b1'),second=race.invoke('b2');race.calls[1].resolve([{...b,id:'b2'}]);await second;race.calls[0].resolve([b]);await first;check(race.focus.length===1&&race.focus[0]==='booking-card-b2','latest notification navigation wins');
 const returned=openHarness(open),returning=returned.invoke('b1');returned.venue('v2');returned.bumpScope();returned.venue('v1');returned.bumpScope();returned.calls[0].resolve([b]);await returning;check(!returned.focus.length,'venue A-B-A invalidates pending notification navigation');
 }
 const qr=extract('  let qrIssueRequest=0;','  function checkinError(');
 const qrHarness=new Function('code',`
 let accountLoadGeneration=1,reputationSharingEnabled=false;
 const state={user:{id:'a'},side:'customer',qr:{qr_token:'old'}},requests=[],messages=[];
 const sb={rpc:name=>new Promise(resolve=>requests.push({name,resolve}))},render=()=>{},toast=m=>messages.push(m);
 const invoke=eval('(function(){'+code+';return issueQR;})()');
 return {state,requests,messages,invoke,bump:()=>accountLoadGeneration++};
 `);
 const q=qrHarness(qr),token='GD1:00000000-1111-4222-8333-444444444444',good={qr_token:token,expires_at:new Date(Date.now()+90000).toISOString()};
 const a=q.invoke();check(q.state.qr===null,'new request hides old code immediately');
 const b=q.invoke();q.requests[1].resolve({data:[good]});await b;
 q.requests[0].resolve({data:{...good,qr_token:'GD1:00000000-1111-4222-8333-555555555555'}});await a;
 check(q.state.qr.qr_token===token&&q.messages.length===1,'latest DinerPass response wins');
 for(const [label,data] of [['expired',{...good,expires_at:new Date(Date.now()-1000).toISOString()}],['bad date',{...good,expires_at:'invalid'}],['bad token',{...good,qr_token:'not-a-token'}],['ambiguous QR response',[good,good]]]){
  const p=q.invoke();q.requests.at(-1).resolve({data});let failed=false;try{await p}catch{failed=true}
  check(failed&&q.state.qr===null,label+' DinerPass rejected');
 }
 const old=q.invoke();q.bump();q.requests.at(-1).resolve({data:good});await old;
 check(q.state.qr===null,'same-account generation change suppresses DinerPass');
 let denied=false;try{await q.invoke(true)}catch{denied=true}check(denied&&q.requests.every(r=>r.name==='issue_guest_qr'),'shared pass remains disabled');
 const reviews=extract('  async function publishReview(','  async function createDispute(');
 const reviewHarness=new Function('code','helpers',`
 let accountLoadGeneration=1,personalReviewsEnabled=true,structuredReviewsEnabled=false,venue={id:'v1'};
 const state={user:{id:'m1'},side:'merchant',merchantLicense:{is_usable:true},reviewVisit:'b1',visits:[{id:'b1',restaurant_id:'v1',status:'confirmed',checked_in_at:new Date().toISOString()}],reviews:[],view:'review-compose'},requests=[],messages=[];
 const verifiedRestaurant=()=>venue,refresh=async()=>{accountLoadGeneration++},toast=m=>messages.push(m);
 const sb={rpc:(action,payload)=>new Promise(resolve=>requests.push({action,payload,resolve}))};
 const invoke=eval('(function(){'+helpers+code+';return publishReview;})()');
 return {state,requests,messages,invoke,venue:id=>{venue={id}},bump:()=>accountLoadGeneration++,structured:()=>structuredReviewsEnabled=true};
 `);
 const helperCode=extract('  const guestReviewCriteria=','  function reviewFeedback(')+'\n'+source.split('\n').find(l=>l.trim().startsWith('const guestReasons='))+'\n'+source.split('\n').find(l=>l.trim().startsWith('function venueReviewWithinWindow('));
 const originalHarness=reviewHarness, makeReview=()=>originalHarness(reviews,helperCode);
 const form={elements:{rating:{value:'9'},comment:{value:'Comportamento cortese e puntuale.'}}};
 const v=makeReview();const valid=v.invoke(form);check(v.requests[0].payload.p_visit_id==='b1'&&v.requests[0].payload.p_rating===9,'valid review preserves existing RPC contract');v.requests[0].resolve({});await valid;
 check(v.state.reviewVisit===null&&v.messages[0].includes('Recensione inviata'),'valid review refresh and confirmation');
 for(const mode of ['venue','account','generation','duplicate','other visit']){
  const t=makeReview();
  if(mode==='duplicate'||mode==='other visit'){if(mode==='duplicate')t.state.reviews=[{visit_id:'b1'}];else t.state.visits[0].restaurant_id='v2';let failed=false;try{await t.invoke(form)}catch{failed=true}check(failed&&!t.requests.length,'reject '+mode+' before review RPC');continue;}
  const p=t.invoke(form);
  if(mode==='venue')t.venue('v2');else if(mode==='account')t.state.user={id:'m2'};else t.bump();
  t.requests[0].resolve({});await p;
  check(t.state.reviewVisit==='b1'&&t.messages.length===0,'stale review response ignored after '+mode+' change');
 }
 const e=makeReview(),failed=e.invoke(form);e.requests[0].resolve({error:{message:'private SQL error'}});let msg='';try{await failed}catch(x){msg=x.message}check(msg.includes('Recensione non salvata')&&!msg.includes('SQL'),'review errors do not expose internal SQL');
 const structured=makeReview();structured.structured();const criteriaForm={elements:{courtesy:{value:'8'},punctuality:{value:'9'},behavior:{value:'7'},comment:{value:'Arrivo puntuale'}}};const pending=structured.invoke(criteriaForm);check(structured.requests[0].action==='publish_guest_review_criteria'&&structured.requests[0].payload.p_courtesy===8&&structured.requests[0].payload.p_punctuality===9&&structured.requests[0].payload.p_behavior===7&&!('p_rating' in structured.requests[0].payload),'structured RPC sends raw criteria, server computes rating');structured.requests[0].resolve({});await pending;const invalid=makeReview();invalid.structured();criteriaForm.elements.behavior.value='';let rejected=false;try{await invalid.invoke(criteriaForm)}catch{rejected=true}check(rejected&&!invalid.requests.length,'missing criterion cannot fall back to single rating');
 const timerCode=extract('  function tickQr(', '  function setView(');
 const timerHarness=new Function('code',`
 let qrTimer=null,accountLoadGeneration=1,node={textContent:''},timers=[],clears=[],expires=0;
 const state={user:{id:'u'},qr:{expires_at:new Date(Date.now()+60000).toISOString()}};
 const document={getElementById:()=>node},setTimeout=f=>{timers.push(f);return timers.length},clearTimeout=id=>clears.push(id),render=()=>expires++;
 const invoke=eval('(function(){'+code+';return tickQr;})()');
 return {state,timers,clears,invoke,replaceNode:()=>{node={textContent:''}},bump:()=>accountLoadGeneration++,expires:()=>expires};
 `);
 const timer=timerHarness(timerCode);timer.invoke();check(timer.timers.length===1,'visible QR schedules exactly one countdown');
 timer.replaceNode();timer.timers[0]();check(timer.timers.length===1,'detached countdown cannot reschedule');
 const timer2=timerHarness(timerCode);timer2.invoke();timer2.bump();timer2.timers[0]();check(timer2.timers.length===1,'previous session countdown cannot reschedule');
 const timer3=timerHarness(timerCode);timer3.invoke();timer3.state.qr={expires_at:new Date(Date.now()+60000).toISOString()};timer3.timers[0]();check(timer3.timers.length===1,'previous QR countdown cannot reschedule for replacement');
 const timer4=timerHarness(timerCode);timer4.state.qr.expires_at=new Date(Date.now()-1000).toISOString();timer4.invoke();check(timer4.state.qr===null&&timer4.expires()===1&&timer4.timers.length===0,'expired QR cleared without another timer');

 const bgCode=extract('  let backgroundNoticeAttempt=null;','  function activityNoticeAction(');
 const bgHarness=new Function('code',`
 let accountLoadGeneration=1,now=100000;
 const state={user:{id:'u'},side:'customer',busy:false},sb={},document={hidden:false},window={navigator:{onLine:true}},Date={now:()=>now},calls=[];
 const refreshNoticeCenter=()=>new Promise(resolve=>calls.push(resolve));
 const invoke=eval('(function(){'+code+';return refreshBackgroundNotices;})()');
 return {state,document,window,calls,invoke,bump:()=>accountLoadGeneration++,advance:ms=>now+=ms};
 `);
 const bg=bgHarness(bgCode),firstBg=bg.invoke();await bg.invoke();check(bg.calls.length===1,'overlapping automatic notification requests coalesced');
 bg.calls[0](true);await firstBg;await bg.invoke();check(bg.calls.length===1,'rapid foreground events skip redundant notification read');
 bg.window.navigator.onLine=false;bg.advance(20000);await bg.invoke(true);check(bg.calls.length===1,'offline background notification reads skipped');
 bg.window.navigator.onLine=true;const recovered=bg.invoke(true);check(bg.calls.length===2,'reconnect resumes notification refresh');
 bg.bump();const newSession=bg.invoke();check(bg.calls.length===3,'old pending refresh cannot block a new session');
 bg.calls[1](true);await recovered;await bg.invoke();check(bg.calls.length===3,'old completion cannot release new request guard');
 bg.advance(61000);const retryBg=bg.invoke();check(bg.calls.length===4,'stalled automatic read can be superseded');
 bg.calls[2](true);bg.calls[3](true);await Promise.all([newSession,retryBg]);
 bg.document.hidden=true;bg.advance(20000);await bg.invoke();check(bg.calls.length===4,'hidden app skips automatic notification read');
 const artCode=extract('  function mountEditionArtwork(','  function render(');
 const artHarness=new Function('code',`
 let accountLoadGeneration=1,nodes=[];
 const state={user:{id:'u'},side:'customer'},window={navigator:{onLine:true}},editionArtCache=new Map(),calls=[],readWithDeadline=task=>task();
 const document={querySelectorAll:s=>s==='[data-edition-revision]'?nodes:[]},sb={rpc:(action,payload)=>new Promise(resolve=>calls.push({action,payload,resolve}))};
 const invoke=eval('(function(){'+code+';return mountEditionArtwork;})()');
 return {state,window,calls,invoke,bump:()=>accountLoadGeneration++,setNodes:x=>nodes=x};
 `);
 const img=(code='original')=>({dataset:{editionCode:code,editionRevision:'same-revision'},isConnected:true,hidden:true,complete:false});
 const art=artHarness(artCode),i1=img(),i2=img();art.setNodes([i1,i2]);art.invoke();art.invoke();check(art.calls.length===1,'same-session artwork requests share cache');
 art.bump();const i3=img();art.setNodes([i3]);art.invoke();check(art.calls.length===2,'new session requests its own artwork');
 art.calls[0].resolve({data:{jpeg:'AAAA'}});for(let i=0;i<5;i++)await Promise.resolve();check(!i1.src&&!i2.src&&!i3.src,'obsolete artwork response cannot populate image');
 art.calls[1].resolve({data:{jpeg:'BBBB'}});for(let i=0;i<5;i++)await Promise.resolve();i3.onload();check(i3.src==='data:image/jpeg;base64,BBBB'&&!i3.hidden,'current authorized artwork displayed');
 const i4=img('other');art.setNodes([i4]);art.window.navigator.onLine=false;art.invoke();check(art.calls.length===2,'offline artwork cache miss does not request server');
 art.window.navigator.onLine=true;art.invoke();check(art.calls.length===3&&art.calls[2].payload.p_code==='other','artwork cache also scoped to edition code');
 art.calls[2].resolve({data:{jpeg:'CCCC'}});for(let i=0;i<5;i++)await Promise.resolve();art.state.side='merchant';i4.onload();check(i4.hidden,'role change prevents delayed artwork reveal');
 const coverCode=extract('  let merchantCoversRead=null;','  function merchantOverview(');
 const coverHarness=new Function('code',`
 let accountLoadGeneration=1,venueScopeGeneration=1,venue={id:'a'},node=null,now=100000;const Date={now:()=>now},readWithDeadline=task=>task();
 const state={user:{id:'u'},side:'merchant'},window={navigator:{onLine:true}},calls=[],document={getElementById:()=>node},verifiedRestaurant=()=>venue,metricNumber=String;
 const sb={rpc:(action,payload)=>new Promise(resolve=>calls.push({payload,resolve}))};
 const invoke=eval('(function(){'+code+';return mountMerchantCovers;})()');
 return {state,window,calls,invoke,setNode:n=>node=n,switchVenue:id=>{venue={id};accountLoadGeneration++;venueScopeGeneration++},bumpScope:()=>venueScopeGeneration++,advance:ms=>now+=ms};
 `);
 const coverNode=()=>{const fields={};return {isConnected:true,fields,querySelector:id=>fields[id]??(fields[id]={textContent:''})}};
 const covers=coverHarness(coverCode),c1=coverNode(),c2=coverNode();covers.setNode(c1);const cRead=covers.invoke();c1.isConnected=false;covers.setNode(c2);const cRead2=covers.invoke();check(covers.calls.length===1,'dashboard redraw shares in-flight cover statistics');
 covers.calls[0].resolve({data:{total:9,month:4,presumed:1}});await Promise.all([cRead,cRead2]);check(!c1.fields['#gd-covers-total']&&c2.fields['#gd-covers-total'].textContent==='9','cover statistics update only attached dashboard');
 await covers.invoke();check(covers.calls.length===1&&c2.fields['#gd-covers-status'].textContent.includes('recente'),'recent verified covers reused during dashboard redraw');covers.advance(15001);const cRead3=covers.invoke();covers.switchVenue('b');const c3=coverNode();c2.isConnected=false;covers.setNode(c3);const cRead4=covers.invoke();check(covers.calls.length===3&&covers.calls[2].payload.p_restaurant_id==='b','new restaurant does not reuse old cover request');
 covers.calls[1].resolve({data:{total:999,month:1,presumed:0}});covers.calls[2].resolve({data:{total:5,month:2,presumed:0}});await Promise.all([cRead3,cRead4]);check(c3.fields['#gd-covers-total'].textContent==='5','stale venue statistics never overwrite active dashboard');
 covers.window.navigator.onLine=false;await covers.invoke();check(covers.calls.length===3&&c3.fields['#gd-covers-status'].textContent.includes('non disponibili'),'offline dashboard does not start another read');
 covers.window.navigator.onLine=true;covers.advance(15001);const stalledCovers=covers.invoke();covers.advance(12001);const replacementCovers=covers.invoke();check(covers.calls.length===5,'stalled dashboard read can be superseded');covers.calls[4].resolve({data:{total:8,month:4,presumed:1}});await replacementCovers;covers.calls[3].resolve({data:{total:999,month:1,presumed:0}});await stalledCovers;check(c3.fields['#gd-covers-total'].textContent==='8','older statistics cannot replace newer result on same dashboard');
 covers.bumpScope();const newScope=covers.invoke();check(covers.calls.length===6,'new scope cannot reuse recent cached cover data');covers.calls[5].resolve({data:{total:2,month:3,presumed:0}});await newScope;check(c3.fields['#gd-covers-status'].textContent.includes('non disponibili'),'invalid cover statistics cannot enter recent cache');const retry=covers.invoke();check(covers.calls.length===7,'invalid cover result permits explicit retry');covers.calls[6].resolve({data:{total:0,month:0,presumed:0}});await retry;check(c3.fields['#gd-covers-total'].textContent==='0','valid zero count rendered after retry');

 {
 const rejects=async f=>{try{await f();return false}catch{return true}};
 const form=fields=>({elements:Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,typeof v==='boolean'?{checked:v}:{value:v}]))});
 const authCode=extract('  async function signupReceipt(','  const dom=')+extract('  function validatedAuthEmail(','  function ownedLocationTarget(');
 const authHarness=new Function('code',`
 const state={side:'customer',section:'pass',user:null,profile:null,applications:[],restaurants:[]},calls=[],messages=[],views=[];
 let response={data:{session:null}},loaded=false,applications=0,proofOk=true,disconnectForm=null;const proofCalls=[],cfg={signupCaptchaRequired:true,supabaseUrl:'https://example.test',supabasePublishableKey:'fixture-public'};const fetch=async(url,options)=>{proofCalls.push({url,body:JSON.parse(options.body),credentials:options.credentials,redirect:options.redirect});if(disconnectForm)disconnectForm.isConnected=false;return {ok:proofOk,json:async()=>({receipt:'a'.repeat(64)})}};
 const registrationEnabled=true,pilotInviteOnly=true,marketingEntry=()=>null,merchantReferralEntry=()=>null,authEmailReturnURL=()=> 'https://www.gooddiner.it/',authMessage=()=> 'Auth non disponibile';
 const sb={auth:{signUp:async payload=>{calls.push(payload);return response}}},window={scrollTo(){},GoodDinerCaptcha:{enabled:()=>true,take:()=> 'fixture-token'},GoodDinerAuthUX:{emailConfirmed:u=>!!u?.email_confirmed_at}},sessionStorage={setItem(){}};
 const refresh=async()=>loaded,toast=m=>messages.push(m),setView=v=>views.push(v),submitApplication=async()=>applications++;
 const api=eval('(function(){'+code+';return {validatedAuthEmail,validateSignupPasswords,signupCustomer,signupMerchant};})()');
 return {state,calls,messages,views,api,proofCalls,setProofOk:v=>proofOk=v,disconnectOnProof:f=>disconnectForm=f,setResponse:r=>response=r,loaded:v=>loaded=v,applications:()=>applications};
 `);
 const auth=authHarness(authCode);
 check(auth.api.validatedAuthEmail('  TEST@Example.com ')==='test@example.com','signup email normalized');
 for(const email of ['','@example.com','a@@example.com','a b@example.com','a@example'])check(await rejects(()=>auth.api.validatedAuthEmail(email)),'invalid email rejected before signup');
 check(await rejects(()=>auth.api.validateSignupPasswords('123456789','123456789'))&&await rejects(()=>auth.api.validateSignupPasswords('a'.repeat(129),'a'.repeat(129)))&&await rejects(()=>auth.api.validateSignupPasswords('1234567890','1234567891')),'password length and confirmation consistently enforced');
 const customerForm=form({nickname:'Cliente',email:'TEST@example.com',password:'1234567890',confirmPassword:'1234567891',termsAck:true,privacyAck:true,pushWanted:true});
 check(await rejects(()=>auth.api.signupCustomer(customerForm))&&auth.calls.length===0,'mismatched signup password never sends request');
 customerForm.elements.confirmPassword.value='1234567890';auth.disconnectOnProof(customerForm);check(await rejects(()=>auth.api.signupCustomer(customerForm))&&auth.calls.length===0,'detached form cannot initiate signup after proof request');customerForm.isConnected=true;auth.disconnectOnProof(null);auth.setProofOk(false);check(await rejects(()=>auth.api.signupCustomer(customerForm))&&auth.calls.length===0,'failed server proof prevents signup');auth.setProofOk(true);await auth.api.signupCustomer(customerForm);check(auth.calls.length===1&&auth.views.at(-1)==='confirm','signup without session prompts email verification');check(auth.proofCalls.at(-1).body.email==='test@example.com'&&!('password' in auth.proofCalls.at(-1).body)&&auth.proofCalls.at(-1).credentials==='omit'&&auth.proofCalls.at(-1).redirect==='error'&&auth.calls[0].options.data.gd_signup_receipt==='a'.repeat(64),'signup submits email and challenge only to proof service, then receipt to Auth');
 auth.setResponse({data:{session:{},user:{id:'u'}}});await auth.api.signupCustomer(customerForm);check(auth.messages.at(-1).includes('Riprova a caricare'),'account created but failed profile refresh is not presented as complete DinerPass');
 const merchantForm=form({name:'Locale',city:'Garda',email:'test@example.com',password:'1234567890',confirmPassword:'1234567890',inviteCode:'a'.repeat(32),pilotAcknowledged:true});
 auth.setResponse({data:{session:{},user:{id:'u',email_confirmed_at:'2026-01-01'}}});auth.loaded(true);auth.state.user={id:'u'};auth.state.applications=[{status:'pending'}];await auth.api.signupMerchant(merchantForm);check(auth.applications()===0,'existing application not submitted a second time during onboarding');
 auth.state.applications=[];merchantForm.elements.city.value='x'.repeat(101);const beforeAuth=auth.calls.length;check(await rejects(()=>auth.api.signupMerchant(merchantForm))&&auth.calls.length===beforeAuth,'oversized merchant city blocked before registration');
 const prefsCode=extract('  async function emailNewsPreference(','  function customerActivityDetail(');
 const prefsState={user:{id:'u'},emailNewsPreference:{allowed:false}},prefCalls=[],prefMessages=[];
 const prefFn=new Function('state','sb','render','toast','let accountLoadGeneration=1;'+prefsCode+'return emailNewsPreference;')(prefsState,{rpc:()=>new Promise(resolve=>prefCalls.push(resolve))},()=>{},m=>prefMessages.push(m));
 const invalidPref=prefFn(true);prefCalls.shift()({data:{allowed:false}});check(await rejects(()=>invalidPref)&&prefsState.emailNewsPreference.allowed===false&&prefMessages.length===0,'mismatched email preference receipt does not claim success');
 const validPref=prefFn(true);prefCalls.shift()({data:{allowed:true}});await validPref;check(prefsState.emailNewsPreference.allowed===true&&prefMessages.length===1,'confirmed email preference saved');
 const invalidType=prefFn(null);prefCalls.shift()({data:{allowed:'false'}});check(await rejects(()=>invalidType)&&prefsState.emailNewsPreference.allowed===true,'malformed consent receipt preserves prior verified state');
 const supportCode=extract('  async function supportRPC(','  function businessContactEntry(');
 const supportState={user:{id:'u'}},supportCalls=[];
 const supportFn=new Function('state','sb','let accountLoadGeneration=1;'+supportCode+'return supportRPC;')(supportState,{rpc:()=>new Promise(resolve=>supportCalls.push(resolve))});
 for(const data of [null,[null],[{id:'a'},{id:'a'}]]){const pending=supportFn('list');supportCalls.shift()({data});check(await rejects(()=>pending),'invalid support history rejected instead of shown as empty');}
 const emptySupport=supportFn('list');supportCalls.shift()({data:[]});check((await emptySupport).length===0,'verified empty support history remains valid');
 const privacyCode=extract('  async function submitPrivacyRequest(','  async function createDispute(');
 const privacyState={user:{id:'u'},privacyRequests:[]},privacyMessages=[];let receipt;
 const privacyFn=new Function('state','sb','render','toast','let accountLoadGeneration=1;'+privacyCode+'return submitPrivacyRequest;')(privacyState,{auth:{getUser:async()=>({data:{user:{id:'u'}}})},from:()=>({insert:()=>({select:()=>({single:async()=>({data:receipt})})})})},()=>{},m=>privacyMessages.push(m));
 const privacyForm=form({kind:'access',details:'Richiesta di accesso'});
 receipt={id:'p1',requester_id:'u',request_kind:'erasure',status:'received',created_at:'2026-12-18T12:00Z'};check(await rejects(()=>privacyFn(privacyForm))&&privacyState.privacyRequests.length===0,'wrong privacy request type cannot be accepted as receipt');
 receipt={...receipt,request_kind:'access',status:'received'};await privacyFn(privacyForm);check(privacyState.privacyRequests.length===1&&privacyMessages.length===1,'matching privacy receipt recorded');
 check(await rejects(()=>privacyFn(privacyForm)),'duplicate open privacy request prevented');
 }

 {
 const code=extract('  async function venueReviewRPC(','  function reviewScore(');
 const state={user:{id:'u'},side:'merchant',venueReviewsMine:[{visit_id:'old'}]},calls=[];
 let generation=1,scope=1,venue={id:'a'};
 const deps={state,sb:{rpc:(action,payload)=>new Promise(resolve=>calls.push({payload,resolve}))},verifiedRestaurant:()=>venue,readWithDeadline:task=>task()};
 Object.defineProperties(deps,{accountLoadGeneration:{get:()=>generation},venueScopeGeneration:{get:()=>scope}});
 const api=Function('deps','with(deps){'+code+';return {venueReviewRPC,loadVenueMine}}')(deps);
 const rejected=async f=>{try{await f();return false}catch{return true}};
 check(await rejected(()=>api.venueReviewRPC('merchant',{restaurant_id:'foreign'}))&&calls.length===0,'review request cannot target foreign active venue');
 const first=api.venueReviewRPC('merchant',{restaurant_id:'a'});scope++;calls[0].resolve({data:{items:[]}});check(await rejected(()=>first),'review result discarded after venue scope changes');
 const second=api.venueReviewRPC('merchant',{restaurant_id:'a'});state.side='customer';calls[1].resolve({data:{items:[]}});check(await rejected(()=>second),'review result discarded after role switch');
 const bad=api.loadVenueMine();calls[2].resolve({data:[{visit_id:'x'},{visit_id:'x'}]});await bad;check(state.venueReviewsMine===null,'duplicate review history marked unavailable');
 const good=api.loadVenueMine();calls[3].resolve({data:[{visit_id:'v1'}]});await good;check(state.venueReviewsMine[0].visit_id==='v1','valid own review history accepted');
 const mfaCode=extract('  let mfaFlow=null,mfaEpoch=0;','  function clearToast()');
 const mfaTest=new Function('code',`
 const state={user:{id:'u',email_confirmed_at:'2026-01-01'},view:'app'},document={getElementById:()=>null},mfaSetupEnabled=true,isAnon=()=>false,readWithDeadline=task=>task();
 let accountLoadGeneration=1,factors={data:{totp:[]}},level={data:{currentLevel:'aal1'}},enrolled=0,html='';
 const sb={auth:{getUser:async()=>({data:{user:state.user}}),mfa:{listFactors:async()=>factors,getAuthenticatorAssuranceLevel:async()=>level,enroll:async()=>{enrolled++;return {data:{id:'x',totp:{secret:''}}}}}}};
 const notice=String,button=String,e=String,setView=v=>state.view=v,toast=()=>{};let api;const render=()=>html=api.mfaSecurityView();
 api=eval('(function(){'+code+';return {openMfaSecurity,enrollMfa,mfaSecurityView};})()');return {api,setFactors:v=>factors=v,setLevel:v=>level=v,html:()=>html,enrolled:()=>enrolled};
 `);
 const mfa=mfaTest(mfaCode);mfa.setFactors({data:{}});check(await rejected(()=>mfa.api.openMfaSecurity())&&mfa.html().includes('Ricarica stato'),'malformed MFA factors offer retry instead of enrollment');
 await mfa.api.enrollMfa();check(mfa.enrolled()===0,'unknown factor state blocks enrollment');
 mfa.setFactors({data:{totp:[]}});mfa.setLevel({data:{currentLevel:'unknown'}});check(await rejected(()=>mfa.api.openMfaSecurity())&&mfa.html().includes('Ricarica stato'),'unknown assurance level not treated as verified');
 mfa.setLevel({data:{currentLevel:'aal1'}});await mfa.api.openMfaSecurity();check(await rejected(()=>mfa.api.enrollMfa())&&mfa.html().includes('Ricarica stato'),'invalid enrollment receipt offers reload');
 await mfa.api.enrollMfa();check(mfa.enrolled()===1,'failed enrollment cannot be repeated without reloading state');
 }

 {
 const launchCode=extract('  function readWithDeadline(','  async function marketingRPC(')+extract('  function scheduleReadiness(','  function bookingControl(')+extract('  async function refreshLaunchStatus(','  function metricNumber(');
 const state={user:{id:'u'},side:'merchant',merchantLicense:{is_usable:true},launchStatus:null},calls=[],renders=[];
 let generation=1,scope=1,venue={id:'a'};
 const read=(kind)=>new Promise(resolve=>calls.push({kind,resolve}));
 const deps={state,verifiedRestaurant:()=>venue,partnerRPC:()=>read('partner'),bookingRPC:()=>read('booking'),scheduleRPC:()=>read('schedule'),marketingCount:v=>Number.isSafeInteger(v)&&v>=0?v:null,render:()=>renders.push(true)};
 Object.defineProperties(deps,{accountLoadGeneration:{get:()=>generation},venueScopeGeneration:{get:()=>scope}});
 const invoke=Function('deps','with(deps){'+launchCode+';return refreshLaunchStatus;}')(deps);
 const validSchedule={capacity:20,duration:90,windows:[{day:1,from:'12:00',to:'14:30'}]};
 const complete=(offset,published,enabled,schedule=validSchedule,paused=false)=>{calls[offset].resolve({published});calls[offset+1].resolve({enabled,online_paused:paused});calls[offset+2].resolve(schedule);};
 const older=invoke(),newer=invoke();complete(3,true,true);await newer;complete(0,false,false);await older;check(state.launchStatus.published===true&&state.launchStatus.online==='active'&&renders.length===1,'latest launch readiness response wins');
 const stale=invoke();scope++;complete(6,false,false);await stale;check(state.launchStatus.published===true&&renders.length===1,'old venue scope cannot replace readiness state');
 for(const [schedule,expected,label] of [[{capacity:20,duration:90,windows:[{}]},null,'malformed interval never active'],[{capacity:501,duration:90,windows:validSchedule.windows},null,'out-of-range capacity never active'],[{...validSchedule,windows:[{day:1,from:'12:00',to:'12:30'}]},null,'too-short service never active'],[{...validSchedule,windows:[...validSchedule.windows,{day:1,from:'13:00',to:'15:00'}]},null,'overlapping windows never active'],[{capacity:20,windows:[]},'setup','all closed week needs setup']]){const offset=calls.length,p=invoke();complete(offset,true,true,schedule);await p;check(state.launchStatus.online===expected,label);}
 const offset=calls.length,p=invoke();complete(offset,true,true,null,true);await p;check(state.launchStatus.online==='paused','known pause remains visible even if schedule read unavailable');
 const raceOffset=calls.length;deps.partnerRPC.flight={uid:'u',g:generation,scope,venue:'a',done:false};const race=invoke();calls[raceOffset].resolve({published:false});await Promise.resolve();deps.partnerRPC.flight={uid:'u',g:generation,scope,venue:'a',done:true,value:{published:true}};calls[raceOffset+1].resolve({enabled:true,online_paused:false});calls[raceOffset+2].resolve(validSchedule);await race;check(state.launchStatus.published===true,'new publication receipt wins over slower readiness reads');
 const unknownOffset=calls.length;const unknown=invoke();calls[unknownOffset].resolve({published:true});deps.partnerRPC.flight={uid:'u',g:generation,scope,venue:'a',done:false};calls[unknownOffset+1].resolve({enabled:true,online_paused:false});calls[unknownOffset+2].resolve(validSchedule);await unknown;check(state.launchStatus.published===null,'pending publication cannot claim stale known readiness');
 }

 {
 const inviteCode=extract('  function marketingEntry(','  function marketingLink('),partnerCode=extract('  function merchantReferralEntry(','  function merchantReferralLink(');
 const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',other='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',window={location:{search:''}};
 const invites=new Function('window','URLSearchParams',inviteCode+partnerCode+'return {marketingEntry,merchantReferralEntry}')(window,URLSearchParams);
 window.location.search='?gd_invite='+id.toUpperCase()+'&gd_source=flyer';check(invites.marketingEntry()?.id===id&&invites.marketingEntry().channel==='flyer','campaign UUID normalized without changing source');
 window.location.search='?gd_invite='+id+'&gd_invite='+other;check(invites.marketingEntry()===null,'ambiguous campaign links rejected');
 window.location.search='?gd_invite='+id+'&gd_source=flyer&gd_source=social';check(invites.marketingEntry()===null,'ambiguous campaign channels rejected');
 window.location.search='?gd_invite='+id+'&gd_source=unexpected';check(invites.marketingEntry()===null,'unknown campaign source rejected');
 window.location.search='?gd_invite='+id;check(invites.marketingEntry()?.channel==='social','legacy source-free invitation remains valid');
 window.location.search='?gd_partner='+id+'&gd_partner='+other;check(invites.merchantReferralEntry()===null,'ambiguous merchant referral rejected');
 const campaignCode=extract('  function verifiedMarketingCustomer(','  function marketingCount(');
 let generation=1,entry={id,channel:'flyer'};
 const state={user:{id:'u'},side:'customer',marketingCustomer:null},calls=[],renders=[];
 const deps={state,marketingEntry:()=>entry,sb:{rpc:(action,payload)=>new Promise(resolve=>calls.push({payload,resolve}))},busy:()=>{},render:()=>renders.push(true),refresh:async()=>{},e:String,button:l=>l};
 Object.defineProperty(deps,'accountLoadGeneration',{get:()=>generation});
 const api=Function('deps','with(deps){'+campaignCode+';return {verifiedMarketingCustomer,marketingCustomer,marketingCustomerPanel};}')(deps);
 check(api.verifiedMarketingCustomer({name:'Locale',restaurant_id:other},entry)===null,'foreign restaurant receipt rejected');
 const load=api.marketingCustomer('info');calls[0].resolve({data:{name:'Locale A',status:'expired'}});await load;check(state.marketingCustomer.entryId===id&&api.marketingCustomerPanel().includes('Locale A'),'campaign receipt bound to current link');
 const request=api.marketingCustomer('request');calls[1].resolve({data:{status:'pending'}});await request;check(state.marketingCustomer.name==='Locale A'&&state.marketingCustomer.status==='pending','partial request receipt uses only same-campaign name');
 entry={id:other,channel:'flyer'};check(!api.marketingCustomerPanel().includes('Locale A')&&api.marketingCustomerPanel().includes('Aggiorna lo stato'),'different venue never shows previous campaign');
 const older=api.marketingCustomer('info'),newer=api.marketingCustomer('info');calls[3].resolve({data:{name:'Locale B',status:'confirmed'}});await newer;calls[2].resolve({data:{name:'Obsoleto',status:'expired'}});await older;check(state.marketingCustomer.name==='Locale B'&&state.marketingCustomer.status==='confirmed','last campaign read wins');
 const uncertain=api.marketingCustomer('request');calls[4].resolve({data:{name:'Locale B'}});let rejected=false;try{await uncertain}catch{rejected=true}check(rejected&&state.marketingCustomer===null,'uncertain check-in receipt clears actions until refresh');
 const stale=api.marketingCustomer('info');generation++;calls[5].resolve({data:{name:'Vecchia sessione'}});await stale;check(state.marketingCustomer===null,'previous session cannot paint campaign');
 const imageCode=extract('  async function marketingImage(','  function marketingAssetForm(');
 const imageHarness=new Function('code',`
 let width=8000,height=6000,validCanvas=true,encoded='data:image/jpeg;base64,AAAA',revoked=0,canvas;
 const URL={createObjectURL:()=> 'blob:fixture',revokeObjectURL:()=>revoked++};
 class Image{get naturalWidth(){return width}get naturalHeight(){return height}set src(v){this.onload()}}
 const document={createElement:()=>canvas={getContext:()=>validCanvas?{fillRect(){},drawImage(){}}:null,toDataURL:()=>encoded}};
 const invoke=eval('(function(){'+code+';return marketingImage;})()');return {invoke,setSize:(w,h)=>{width=w;height=h},setCanvas:v=>validCanvas=v,setEncoded:v=>encoded=v,canvas:()=>canvas,revoked:()=>revoked};
 `);
 const images=imageHarness(imageCode),file={type:'image/jpeg',size:1200000};
 await images.invoke(file,1200,650000);check(images.canvas().width===1200&&images.canvas().height===900&&images.revoked()===1,'48 megapixel image resized for kit and object URL released');
 images.setSize(10000,10000);rejected=false;try{await images.invoke(file,1200,650000)}catch{rejected=true}check(rejected&&images.revoked()===2,'oversized decoded image rejected and URL released');
 images.setSize(0,0);rejected=false;try{await images.invoke(file,1200,650000)}catch{rejected=true}check(rejected&&images.revoked()===3,'invalid decoded dimensions rejected');
 images.setSize(200,100);images.setEncoded('data:,');rejected=false;try{await images.invoke(file,1200,650000)}catch{rejected=true}check(rejected&&images.revoked()===4,'invalid canvas encoding not stored as image');
 const previewCode=extract('  function marketingPreview(','  const marketingTabs=');
 const preview=new Function('marketingArt','notice',previewCode+'return marketingPreview;')(()=>{throw Error('QR unavailable')},String);check(preview({},'flyer').includes('Anteprima non disponibile'),'broken artwork preview does not crash marketing screen');
 }

 {
 const code=extract('  const favoriteVenueCache=','  function focusDiscoveryFavorite(');
 let blocked=false,stored=null;
 const state={user:{id:'u'},side:'customer',view:'booking-customer',customerBookingTab:'discover',discoveryDirectory:[{id:'a',name:'A',published:true},{id:'hidden',name:'Hidden',published:false}],bookingCatalog:[]};
 const api=new Function('state','window','validDiscoveryRows','discoveryPublicIndex',code+'return {favoriteVenueIds,toggleFavoriteVenue};')(state,{localStorage:{getItem:()=>stored,setItem:(key,value)=>{if(blocked)throw Error('storage');stored=value;}}},r=>r,r=>new Map(r.filter(x=>x.published!==false).map(x=>[x.id,x])));
 check(api.toggleFavoriteVenue('a')&&api.favoriteVenueIds().has('a')&&stored==='["a"]','favorite persists before success');
 blocked=true;check(!api.toggleFavoriteVenue('a')&&api.favoriteVenueIds().has('a'),'storage failure leaves previous favorite unchanged');
 check(!api.toggleFavoriteVenue('hidden'),'unpublished directory record cannot be added to favorites');
 blocked=false;check(api.toggleFavoriteVenue('a')&&!api.favoriteVenueIds().has('a')&&stored==='[]','favorite removal persisted');
 state.user={id:'preview-only-user'};blocked=true;check(api.toggleFavoriteVenue('a')&&api.favoriteVenueIds().has('a'),'preview remains isolated from storage');
 }
 {
 const code=extract('  const accountHistorySerial=','  async function supportRPC(');
 const state={user:{id:'u'},side:'customer',view:'help',section:'profile',profilePanel:'privacy',supportRequests:null,reputationAccesses:null},renders=[],calls=[];
 let generation=1;const deps={state,render:()=>renders.push(true)};
 Object.defineProperty(deps,'accountLoadGeneration',{get:()=>generation});
 const api=Function('deps','with(deps){'+code+';return {readAccountHistory,validReputationAccesses,accountHistorySerial};}')(deps);
 const read=()=>new Promise(resolve=>calls.push(resolve));
 const a=api.readAccountHistory('supportRequests',read),b=api.readAccountHistory('supportRequests',read);calls[1]([{id:'new'}]);await b;calls[0]([{id:'old'}]);await a;check(state.supportRequests[0].id==='new'&&renders.length===1,'latest support history wins');
 const c=api.readAccountHistory('supportRequests',read);generation++;calls[2]([{id:'stale'}]);await c;check(state.supportRequests[0].id==='new','old account generation cannot replace history');
 const d=api.readAccountHistory('supportRequests',read);state.view='app';calls[3]([{id:'offscreen'}]);await d;check(state.supportRequests[0].id==='new','navigation away prevents obsolete render');
 state.view='help';const f=api.readAccountHistory('supportRequests',read);api.accountHistorySerial.supportRequests++;calls[4]([{id:'before-write'}]);await f;check(state.supportRequests[0].id==='new','support mutation invalidates outstanding read');
 check(api.validReputationAccesses([{restaurant:'Locale',accessed_at:'2026-12-01T10:00:00Z',review_count:0}]),'valid reputation history accepted');
 check(!api.validReputationAccesses([{restaurant:'Locale',accessed_at:'invalid',review_count:2}])&&!api.validReputationAccesses([{restaurant:'Locale',accessed_at:'2026-12-01',review_count:true}]),'malformed reputation rows rejected');
 state.reputationAccesses=[{restaurant:'old'}];const e=api.readAccountHistory('reputationAccesses',async()=>null,api.validReputationAccesses);let failed=false;try{await e}catch{failed=true}check(failed&&state.reputationAccesses===null,'unverified privacy history is not displayed as empty or current');
 }

 {
 const ledger=extract('  async function rewardsLedgerRPC(','  function partnerLedgerView(');
 const kit=extract('  async function marketingRPC(','  function verifiedMarketingCustomer('),partner=extract('  async function partnerRPC(','  function partnerBadge(');
 const state={user:{id:'u'},side:'merchant',marketingData:null,marketingPartner:null,partnerLedger:null,launchStatus:{published:false,online:'active'}};
 let g=1,scope=1,venue={id:'a'};const calls=[];
 const deps={state,verifiedRestaurant:()=>venue,sb:{rpc:(name,payload)=>new Promise((resolve,reject)=>calls.push({name,payload,resolve,reject}))}};
 Object.defineProperties(deps,{accountLoadGeneration:{get:()=>g},venueScopeGeneration:{get:()=>scope}});
 const api=Function('deps','with(deps){'+extract('  function readWithDeadline(','  async function marketingRPC(')+kit+partner+ledger+';return {marketingRPC,partnerRPC,rewardsLedgerRPC};}')(deps);
 const first=api.marketingRPC('stats'),second=api.marketingRPC('stats');check(calls.length===1,'identical marketing stats requests share one RPC');
 calls[0].resolve({data:{pending:[]}});await Promise.all([first,second]);check(state.marketingData.pending.length===0,'shared marketing read accepted');
 const stale=api.marketingRPC('stats'),write=api.marketingRPC('assets',{p_logo:'new'}),readDuringWrite=api.marketingRPC('stats');check(calls.length===3,'read during marketing mutation shares pending result');
 let refused=false;try{await api.marketingRPC('assets',{p_logo:'duplicate'})}catch{refused=true;}check(refused&&calls.length===3,'concurrent marketing mutations not duplicated');
 calls[2].resolve({data:{pending:[],logo:'new'}});await Promise.all([write,readDuringWrite]);calls[1].resolve({data:{pending:[],logo:'old'}});const staleResult=await stale;check(state.marketingData.logo==='new'&&staleResult.logo==='new','stale marketing read cannot undo asset mutation');
 const oldPartner=api.partnerRPC(),publish=api.partnerRPC('publish',{p_publish:true});calls[4].resolve({data:{published:true}});await publish;calls[3].resolve({data:{published:false}});await oldPartner;check(state.marketingPartner.published===true&&state.launchStatus.published===true,'stale partner stats cannot undo publication');
 const firstLedger=api.rewardsLedgerRPC(),duplicateLedger=api.rewardsLedgerRPC();check(calls.length===6,'duplicate ledger reads coalesced');calls[5].resolve({data:{ledger:[],eligible:[]}});await Promise.all([firstLedger,duplicateLedger]);
 const badLedger=api.rewardsLedgerRPC();calls[6].resolve({data:{ledger:{},eligible:[]}});let invalid=false;try{await badLedger}catch{invalid=true;}check(invalid&&Array.isArray(state.partnerLedger.ledger),'malformed rewards ledger rejected without replacing last valid data');
 const former=api.marketingRPC('stats');scope++;const next=api.marketingRPC('stats');calls[8].resolve({data:{pending:[],logo:'current'}});await next;calls[7].resolve({data:{pending:[],logo:'foreign'}});let denied=false;try{await former}catch{denied=true;}check(denied&&state.marketingData.logo==='current','venue generation invalidates shared reads');
 const failed=api.partnerRPC();calls[9].reject(Error('connection interrupted'));let failedRead=false;try{await failed}catch{failedRead=true;}check(failedRead,'failed read propagates without fake data');
 const retry=api.partnerRPC();calls[10].resolve({data:{published:true}});await retry;check(calls.length===11&&state.marketingPartner.published,'failed read can be retried explicitly');
 }

 {
 const code=extract('  function readWithDeadline(','  async function marketingRPC('),timers=new Map(),cleared=[];
 let serial=0;
 const setTimer=(fn,ms)=>{const id=++serial;timers.set(id,{fn,ms});return id;},clearTimer=id=>{cleared.push(id);timers.delete(id);};
 const expire=()=>{const [id,t]=timers.entries().next().value;timers.delete(id);t.fn();};
 const deadline=new Function('setTimeout','clearTimeout',code+'return readWithDeadline;')(setTimer,clearTimer);
 let release;const slow=deadline(()=>new Promise(r=>release=r));check(timers.get(serial).ms===12000,'read has 12 second deadline');
 expire();let timed=false;try{await slow}catch(e){timed=e.message.includes('Connessione lenta');}check(timed,'stalled read rejects with actionable message');release('old');await Promise.resolve();check(!timers.size,'late response leaves no active timer');
 check(await deadline(()=>Promise.resolve('new'))==='new'&&!timers.size,'successful read cancels timer');
 let failed=false;try{await deadline(()=>{throw Error('offline');})}catch{failed=true;}check(failed&&!timers.size,'synchronous read failure cancels timer');
 let rejectAsync;const asyncFailure=deadline(()=>new Promise((r,j)=>rejectAsync=j));rejectAsync(Error('offline'));failed=false;try{await asyncFailure}catch{failed=true;}check(failed&&!timers.size,'asynchronous read failure cancels timer');
 const state={user:{id:'u'},side:'merchant',marketingData:{logo:'before'}},calls=[];
 const deps={state,accountLoadGeneration:1,venueScopeGeneration:1,verifiedRestaurant:()=>({id:'a'}),setTimeout:setTimer,clearTimeout:clearTimer,sb:{rpc:(name,payload)=>new Promise(resolve=>calls.push({payload,resolve}))}};
 const api=Function('deps','with(deps){'+code+extract('  async function marketingRPC(','  function verifiedMarketingCustomer(')+';return marketingRPC;}')(deps);
 const old=api('stats');expire();failed=false;try{await old}catch{failed=true;}check(failed&&state.marketingData.logo==='before','expired dashboard read preserves previous state');
 const fresh=api('stats');calls[1].resolve({data:{logo:'fresh'}});await fresh;calls[0].resolve({data:{logo:'late'}});await Promise.resolve();check(calls.length===2&&state.marketingData.logo==='fresh','explicit read retry ignores late response');
 const write=api('assets',{p_logo:'new'});check(!timers.size,'mutation has no artificial read timeout');calls[2].resolve({data:{logo:'new'}});await write;check(state.marketingData.logo==='new','mutation result verified normally');
 }

 {
 const code=extract('  const verifiedOwnedVenues=','  function rememberSelectedVenue(')+extract('  function ownVerifiedVenue(','  function merchantVenueList(');
 const own={id:'a',owner_id:'u',verified_at:'2026-01-01'},other={id:'b',owner_id:'foreign',verified_at:'2026-01-01'},suspended={id:'s',owner_id:'u',verified_at:'2026-01-01',suspended_at:'2026-02-01'};
 const state={user:null,side:'merchant',restaurants:[{id:'orphan',verified_at:'2026-01-01'},null,own,other,suspended]};
 const api=Function('state',code+'return {verifiedOwnedVenues,verifiedRestaurant,ownVerifiedVenue};')(state);
 check(api.verifiedOwnedVenues().length===0&&!api.verifiedRestaurant(),'signed out cannot resolve ownerless restaurant');
 state.user={id:'u'};check(api.verifiedOwnedVenues().length===1&&api.ownVerifiedVenue('a')===own&&!api.ownVerifiedVenue('b')&&!api.ownVerifiedVenue('s'),'only verified nonsuspended owned venue resolved');
 state.selectedVenueId='b';check(!api.verifiedRestaurant(),'foreign selected venue is never silently accepted');
 state.side='customer';check(!api.ownVerifiedVenue('a'),'customer context cannot edit owned venue');
 const switchCode=extract('  async function switchOwnedVenue(','  const currentVenue=');
 let accountLoadGeneration=1;const scopeState={user:{id:'u'},busy:false,merchantLicense:null,visits:[1],reviews:[1]},messages=[],busyCalls=[];
 let nextLoad=true,selected={id:'old'},advanceExtra=false;
 const deps={state:scopeState,ownVerifiedVenue:id=>id==='a'?own:null,verifiedRestaurant:()=>selected,lockedScan:false,busy:v=>{scopeState.busy=v;busyCalls.push(v);},clearVenueScope:()=>{scopeState.merchantLicense=null;},rememberSelectedVenue:id=>selected={id},render:()=>{},goSection:()=>{},window:{scrollTo(){}},toast:x=>messages.push(x),loadAccount:async()=>{accountLoadGeneration++;if(advanceExtra)accountLoadGeneration++;return nextLoad;}};
 Object.defineProperty(deps,'accountLoadGeneration',{get:()=>accountLoadGeneration,set:v=>accountLoadGeneration=v});
 const invoke=Function('deps','with(deps){'+switchCode+'return switchOwnedVenue;}')(deps);
 await invoke('foreign');check(!messages.length&&!busyCalls.length,'unowned venue cannot start account refresh');
 await invoke('a');check(messages[0].includes('non completamente verificati')&&!scopeState.busy&&!scopeState.visits.length&&!scopeState.reviews.length,'venue switch without verified access cannot claim active status');
 selected={id:'old'};advanceExtra=true;await invoke('a');check(messages.length===1&&scopeState.busy,'superseded switch cannot unlock newer operation');
 }

 {
 const code=extract('  function handleAuthEvent(','  async function init(');
 let generation=1,flow=null,starting=false;
 const state={user:{id:'a'},profile:{id:'a'},bookings:['private'],view:'app'},timers=[],renders=[],refreshes=[],busyCalls=[];
 let authUser={id:'a'};
 const deps={state,clearAccountState:()=>{state.user=null;state.profile=null;state.bookings=[];flow=null;},clearToast:()=>{},busy:v=>busyCalls.push(v),render:()=>renders.push(state.view),setTimeout:fn=>{timers.push(fn);},refresh:()=>refreshes.push(1),readWithDeadline:f=>f(),sb:{auth:{getUser:async()=>({data:{user:authUser}})}}};
 Object.defineProperties(deps,{accountLoadGeneration:{get:()=>generation,set:v=>generation=v},recoverySession:{get:()=>flow,set:v=>flow=v},starting:{get:()=>starting}});
 const api=Function('deps','with(deps){'+code+'return {handleAuthEvent,passwordIdentity};}')(deps);
 api.handleAuthEvent('SIGNED_OUT',null);check(!state.user&&!state.bookings.length&&state.view==='landing'&&generation===2,'signout event immediately clears private data');
 state.user={id:'b'};state.bookings=['b'];state.view='app';api.handleAuthEvent('SIGNED_IN',{user:{id:'c'}});check(!state.user&&!state.bookings.length&&state.view==='signin'&&generation===3,'account replacement clears former identity before refresh');
 timers[0]();check(!refreshes.length,'superseded auth callback cannot reload new session');timers[1]();check(refreshes.length===1,'latest auth callback reloads session');
 api.handleAuthEvent('PASSWORD_RECOVERY',{user:{id:'c'}});check(flow?.uid==='c'&&state.view==='reset'&&generation===4,'recovery event binds reset to server session identity');
 authUser={id:'other'};check(!await api.passwordIdentity('c',4),'wrong server identity rejects password operation');
 authUser={id:'c'};check(await api.passwordIdentity('c',4)&&!await api.passwordIdentity('c',3),'password identity requires current generation');
 api.handleAuthEvent('PASSWORD_RECOVERY',null);check(!flow&&state.view==='signin','missing recovery session cannot enter reset view');
 }

 {
 const sourceCode=extract("        case 'reset-form':","        case 'profile-form':");
 const changeCode=extract("case 'change-password-form':","        case 'owned-location-form':");
 let accountLoadGeneration=1,recoverySession={uid:'a'},authUser='a',release,updates=0;
 const state={view:'reset',user:{id:'a',email_confirmed_at:'2026-01-01'}},messages=[];
 const form={elements:{password:{value:'valid-password'},confirmPassword:{value:'valid-password'}},reset(){}};
 const deps={state,form,validateSignupPasswords:()=>{},passwordIdentity:async(uid,g)=>uid===authUser&&g===accountLoadGeneration,sb:{auth:{updateUser:()=>{updates++;return new Promise(r=>release=r);}}},authMessage:()=> 'generic',refresh:async()=>{accountLoadGeneration++;return true;},toast:m=>messages.push(m),isAnon:()=>false};
 Object.defineProperties(deps,{accountLoadGeneration:{get:()=>accountLoadGeneration,set:v=>accountLoadGeneration=v},recoverySession:{get:()=>recoverySession,set:v=>recoverySession=v}});
 const run=Function('deps','with(deps){return async function(kind){switch(kind){'+sourceCode+changeCode+'}}}')(deps);
 recoverySession=null;let denied=false;try{await run('reset-form')}catch{denied=true;}check(denied&&updates===0,'direct reset form cannot write without recovery event');
 recoverySession={uid:'a'};authUser='b';denied=false;try{await run('reset-form')}catch{denied=true;}check(denied&&updates===0,'recovery mismatch prevents password write');
 authUser='a';const pending=run('reset-form');await Promise.resolve();check(updates===1,'verified recovery invokes one password write');accountLoadGeneration++;recoverySession=null;state.user={id:'b'};state.view='app';release({error:null});await pending;check(messages.length===0&&state.user.id==='b','stale reset response cannot claim password change in new session');
 recoverySession={uid:'b'};authUser='b';state.view='reset';const valid=run('reset-form');await Promise.resolve();release({error:null});await valid;check(messages[0]==='Password aggiornata.'&&!recoverySession&&form.elements.password.value==='','verified reset clears password fields and recovery session');
 authUser='a';denied=false;try{await run('change-password-form')}catch{denied=true;}check(denied&&updates===2,'profile password change refuses different server identity');
 }

 {
 const code=extract('  const countPayload=','  async function loadMoreHistory(');
 const api=Function('readWithDeadline',code+'return {countPayload,accountRead};')(task=>task());
 const keys=['confirmed_visits','published_reviews'],good={confirmed_visits:0,published_reviews:'12'};
 check(api.countPayload({data:[good]},keys)===good,'valid zero and integer string totals retained');
 for(const bad of [{confirmed_visits:false,published_reviews:0},{confirmed_visits:'',published_reviews:0},{confirmed_visits:1.5,published_reviews:0},{confirmed_visits:-1,published_reviews:0},{confirmed_visits:Infinity,published_reviews:0},{confirmed_visits:9007199254740992,published_reviews:0},{confirmed_visits:' 2 ',published_reviews:0}]){
  check(api.countPayload({data:bad},keys)===null,'invalid total is not interpreted as a real count');
 }
 check(api.countPayload({data:[good,good]},keys)===null,'ambiguous aggregate rows rejected');
 check(api.countPayload({data:good,error:{message:'offline'}},keys)===null,'error result cannot advertise totals');
 const results=await Promise.all([api.accountRead(()=>Promise.reject(Error('offline'))),api.accountRead(()=>({data:[good]})),api.accountRead(()=>{throw Error('sync failure');})]);
 check(results[0].error&&results[2].error&&api.countPayload(results[1],keys)===good,'independent read failures preserve successful aggregate');
 const expired=Function('readWithDeadline',code+'return accountRead;')(()=>Promise.reject(Error('deadline')));
 check((await expired(()=>good)).error,'expired account read resolves as unavailable rather than breaking all reads');
 }

 {
 const code=extract('  const countPayload=','  async function loadMoreHistory(');
 const api=Function('readWithDeadline',code+'return {accountRead,accountRows};')(task=>task());
 const good={data:[{id:'one'}],error:null};
 check(await api.accountRows(()=>good)===good,'valid account rows preserved');
 for(const bad of [null,undefined,{data:{}},{data:[null]},{data:[{id:''}]},{data:[{id:2}]},{data:[{id:'x'}],error:{message:'offline'}}]){
  const result=await api.accountRows(()=>bad);check(result.error&&result.data.length===0,'unverified account list cannot populate session');
 }
 const results=await Promise.all([api.accountRows(()=>Promise.reject(Error('offline'))),api.accountRows(()=>good)]);
 check(results[0].error&&results[1]===good,'failed startup list does not suppress successful sibling list');
 const expired=Function('readWithDeadline',code+'return accountRows;')(()=>Promise.reject(Error('deadline')));
 check((await expired(()=>good)).error,'slow account list fails closed');
 }

 {
 const code=extract('  async function changeBookingControl(','  function roomPreference(');
 const state={user:{id:'m'},side:'merchant',merchantLicense:{is_usable:true},bookingSettings:{enabled:true,online_paused:false,room_enabled:true,max_party:8},bookingSchedule:{},bookingAgendaPanel:'room',roomData:{},registerData:{auto_confirm:true}},calls=[],toasts=[],busyCalls=[];
 let scope=1,accountLoadGeneration=1;
 const deps={state,verifiedRestaurant:()=>({id:'v'}),scheduleReadiness:()=> 'active',window:{confirm:()=>true},busy:v=>busyCalls.push(v),render:()=>{},toast:x=>toasts.push(x),bookingRPC:(action,payload)=>new Promise(resolve=>calls.push({action,payload,resolve}))};
 Object.defineProperties(deps,{accountLoadGeneration:{get:()=>accountLoadGeneration},venueScopeGeneration:{get:()=>scope}});
 const invoke=Function('deps','with(deps){'+code+'return changeBookingControl;}')(deps);
 await invoke('invalid');check(calls.length===0,'unknown booking control cannot mutate');
 state.merchantLicense.is_usable=false;await invoke('pause');check(calls.length===0,'unlicensed merchant cannot toggle reception');state.merchantLicense.is_usable=true;
 const missing=invoke('pause');calls[0].resolve({online_paused:true});let denied=false;try{await missing}catch{denied=true;}check(denied&&!state.bookingSettings.online_paused&&!toasts.length,'incomplete control receipt cannot claim success');
 const stale=invoke('pause');scope++;calls[1].resolve({...state.bookingSettings,online_paused:true});await stale;check(!state.bookingSettings.online_paused&&!toasts.length,'stale venue control cannot overwrite current settings');
 const ok=invoke('room');calls[2].resolve({...state.bookingSettings,room_enabled:false});await ok;check(!state.bookingSettings.room_enabled&&state.bookingAgendaPanel==='service'&&!state.registerData.auto_confirm&&state.roomData===null,'verified room disable clears table and auto confirm state');
 }

 {
 const code=extract('  function privacy()','  function termsView()');
 const view=Function('factualNoShowEnabled','bookingReputationEnabled','button',code+'return privacy;')(true,false,String)();
 check(view.includes('termine ordinario di risposta è un mese')&&view.includes('due ulteriori mesi'),'privacy notice describes rights deadline and conditional extension');
 check(view.includes('Fotocamera, mappa e notifiche')&&view.includes('OpenStreetMap e Photon')&&view.includes('sottoscrizione del dispositivo'),'privacy notice identifies optional camera, map and push processing');
 check(view.includes('Nessuna nuova consultazione tra locali')&&!view.includes('La consultazione per una prenotazione è disponibile'),'disabled reputation notice avoids active sharing claim');
 }

 {
 const code=extract('  async function detachPushBeforeLogout(','  const activityNoticeLabels=')+extract('  async function signOut(){','  async function startCamera(){');
 const setup=()=>{
  const state={user:{id:'a'},busy:false,view:'app'},calls=[],clears=[],unsubs=[];
  let g=1,resolveReg,resolveSub,resolveRPC,resolveAuth;
  const sub={endpoint:'fixture',unsubscribe:async()=>unsubs.push(true)},reg={pushManager:{getSubscription:()=>new Promise(r=>resolveSub=r)}};
  const deps={state,readWithDeadline:task=>task(),pushRegistration:()=>new Promise(r=>resolveReg=r),pushDeviceRPC:(action,payload)=>{calls.push(action);return new Promise(r=>resolveRPC=r)},sb:{auth:{signOut:()=>{calls.push('signOut');return new Promise(r=>resolveAuth=r)}}},isAnon:()=>false,busy:v=>state.busy=v,clearAccountState:()=>{clears.push(true);state.user=null;},clearToast:()=>{},render:()=>{},sessionStorage:{removeItem:()=>{}},refresh:async()=>true,authMessage:()=> 'generic'};
  Object.defineProperty(deps,'accountLoadGeneration',{get:()=>g,set:v=>g=v});
  const api=Function('deps','with(deps){'+code+'return {signOut,detachPushBeforeLogout};}')(deps);
  return {api,state,calls,clears,unsubs,swap:()=>{g++;state.user={id:'b'};state.busy=false;},reg:()=>resolveReg(reg),sub:()=>resolveSub(sub),rpc:()=>resolveRPC({subscribed:false}),auth:()=>resolveAuth({error:null})};
 };
 let h=setup(),pending=h.api.signOut();h.swap();h.reg();await pending;check(!h.calls.length&&!h.clears.length&&!h.unsubs.length&&h.state.user.id==='b','stale logout registration cannot revoke or sign out a replacement account');
 h=setup();pending=h.api.signOut();h.reg();await Promise.resolve();h.sub();await Promise.resolve();check(h.calls[0]==='unsubscribe','logout detaches original device');h.swap();h.rpc();await pending;check(h.calls.length===1&&!h.unsubs.length&&!h.clears.length,'stale logout receipt cannot detach new account device or sign out');
 h=setup();pending=h.api.signOut();h.reg();await Promise.resolve();h.sub();await Promise.resolve();h.rpc();for(let i=0;i<6;i++)await Promise.resolve();check(h.calls.includes('signOut'),'current logout proceeds after device detach');h.swap();h.auth();await pending;check(h.state.user.id==='b'&&!h.clears.length,'old signout response cannot clear replacement UI');
 h=setup();pending=h.api.signOut();await h.api.signOut();h.reg();await Promise.resolve();h.sub();await Promise.resolve();h.rpc();for(let i=0;i<6;i++)await Promise.resolve();h.auth();await pending;check(h.calls.filter(x=>x==='signOut').length===1&&h.clears.length===1&&!h.state.busy&&h.state.view==='landing','single current logout clears account exactly once');
 }
 return passed;
}
module.exports=run;
if(require.main===module)run(fs.readFileSync(path.join(__dirname,'..','official.js'),'utf8')).then(rows=>{for(const r of rows)console.log('PASS '+r);}).catch(e=>{console.error(e);process.exitCode=1;});
