'use strict';
const fs=require('node:fs'),path=require('node:path');
async function run(source){
 const passed=[],check=(v,m)=>{if(!v)throw Error(m);passed.push(m)};
 const extract=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);if(i<0||j<=i)throw Error('Missing '+a);return source.slice(i,j);};
 const notice=extract('  let noticeRequest=0;','  function activityNoticeAction(');
 const noticeHarness=new Function('code',`
 let accountLoadGeneration=1;
 const state={user:{id:'a'},side:'customer',activityNotices:{items:[{key:'old'}]},bookingNotices:{items:[]},noticeRefreshAt:42};
 const requests=[],sb={},badges=[];
 const activityNoticeRPC=(action,keys)=>new Promise(resolve=>requests.push({type:'activity',action,keys,resolve}));
 const scheduleRPC=action=>new Promise(resolve=>requests.push({type:'booking',action,resolve}));
 const updateNoticeBadge=()=>badges.push(1),renders=[],render=()=>renders.push(1);
 const invoke=eval('(function(){'+code+';return refreshNoticeCenter;})()');
 return {state,requests,badges,renders,invoke,bump:()=>accountLoadGeneration++};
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
 let accountLoadGeneration=1,venue={id:'v1'};
 const state={user:{id:'u1'},side:'merchant',view:'booking-notices',bookings:[],bookingAgendaStatus:'confirmed',bookingAgendaSearch:'old',bookingAgendaPanel:'service'};
 const calls=[],messages=[],focus=[],busyCalls=[];
 const verifiedRestaurant=()=>venue,bookingRPC=(action,payload)=>new Promise(resolve=>calls.push({action,payload,resolve})),toast=m=>messages.push(m),busy=b=>busyCalls.push(b);
 const bookingArchived=b=>Date.parse(b.starts_at)<Date.now()-86400000,romeDay=d=>d.toISOString().slice(0,10),render=()=>{};
 let fail=false;
 const openBookings=async merchant=>{if(fail)throw Error('offline');state.view=merchant?'booking-merchant':'booking-customer';};
 const document={getElementById:id=>({focus:()=>focus.push(id),scrollIntoView:()=>{}})};
 const invoke=eval('(function(){'+code+';return openNoticeBooking;})()');
 return {state,calls,messages,focus,busyCalls,invoke,venue:id=>{venue={id}},fail:()=>{fail=true},bump:()=>accountLoadGeneration++};
 `);
 const b={id:'b1',restaurant_id:'v1',starts_at:new Date(Date.now()-172800000).toISOString()};
 const h=openHarness(open),p=h.invoke('b1');check(h.calls[0].payload.restaurant_id==='v1','booking lookup scoped to selected venue');h.calls[0].resolve([b]);await p;
 check(h.state.bookingAgendaPanel==='archive'&&h.state.bookings[0].id==='b1'&&h.focus[0]==='booking-card-b1','archived booking opens and receives focus');
 const f=openHarness(open),wrong=f.invoke('b1');f.calls[0].resolve([null,{...b,restaurant_id:'v2'}]);await wrong;check(f.state.view==='booking-notices'&&!f.state.bookings.length&&f.messages.length===1,'wrong venue booking rejected');
 const z=openHarness(open),stale=z.invoke('b1');z.venue('v2');z.calls[0].resolve([b]);await stale;check(!z.state.bookings.length&&!z.focus.length,'venue change suppresses pending navigation');
 const g=openHarness(open),switched=g.invoke('b1');g.bump();g.calls[0].resolve([b]);await switched;check(!g.state.bookings.length&&!g.focus.length,'session change suppresses pending navigation');
 const o=openHarness(open);o.fail();const offline=o.invoke('b1');o.calls[0].resolve([b]);try{await offline}catch{}check(o.state.bookingAgendaPanel==='service'&&o.state.bookingAgendaStatus==='confirmed'&&o.state.bookingAgendaSearch==='old','failed agenda load preserves filters');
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
 for(const [label,data] of [['expired',{...good,expires_at:new Date(Date.now()-1000).toISOString()}],['bad date',{...good,expires_at:'invalid'}],['bad token',{...good,qr_token:'not-a-token'}]]){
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
 return passed;
}
module.exports=run;
if(require.main===module)run(fs.readFileSync(path.join(__dirname,'..','official.js'),'utf8')).then(rows=>{for(const r of rows)console.log('PASS '+r);}).catch(e=>{console.error(e);process.exitCode=1;});
