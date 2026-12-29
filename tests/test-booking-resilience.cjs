'use strict';
const fs=require('node:fs'),path=require('node:path');
async function run(source){
 const anchor="return {init,render,state,client:()=>sb,setView,resetScanner,version:'1.0'};";
 if(!source.includes(anchor))throw Error('Controller export changed');
 const h=source.replace(anchor,"return {init,render,state,client:()=>sb,setView,resetScanner,version:'1.0',openBookings,refreshBookingDraft,invalidateBookingSlots,events,changeAgendaSelection,agendaFilteredRows,loadBookingPage,merchantBookingView,openRoom,roomAssignmentCapacity,setMock:x=>{sb=x},bump:()=>{accountLoadGeneration++}};").replace(/GD\.init\(\);\s*$/,'');
 const app={innerHTML:'',classList:{toggle(){}}},toast={textContent:''},handlers={},doc={getElementById:id=>id==='app'?app:id==='toast'?toast:null,addEventListener:(n,fn)=>handlers[n]=fn};
 const win={location:{search:'',origin:'https://buontavolo.vercel.app'},GOODDINER_PUBLIC_CONFIG:{personalReviewsEnabled:true},GoodDinerAuthUX:{emailConfirmed:()=>true},scrollTo(){}};
 new Function('window','document','setTimeout','clearTimeout',h)(win,doc,()=>0,()=>{});
 const gd=win.GD,st=gd.state,passed=[],check=(v,msg)=>{if(!v)throw Error(msg);passed.push(msg)};
 const venue={id:'v1',name:'Locale A',city:'Verona',max_party:6,owner_id:'m1',verified_at:'2026-01-01'},b={id:'b1',restaurant_id:'v1',restaurant_name:'Locale A',booking_name:'Cliente A',starts_at:new Date(Date.now()+3600000).toISOString(),party:2,status:'confirmed',source:'online'};
 Object.assign(st,{user:{id:'c1',email:'c1@example.invalid',email_confirmed_at:'2026-01-01'},profile:{id:'c1',nickname:'Cliente A',customer_code:'GD-A'},side:'customer',restaurants:[venue]});
 gd.setMock({rpc:async(n,p)=>p.p_action==='list'?{data:[b]}:p.p_action==='catalog'?{data:[venue]}:{error:{message:'OFFLINE'}}});
 await gd.openBookings();check(st.bookings.length===1&&st.bookingPartial&&app.innerHTML.includes('Alcune informazioni non sono disponibili'),'customer history survives waitlist failure');
 await gd.openBookings(false,'v1');check(st.bookingVenue?.id==='v1','venue selection');
 const recoveryDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+86400000));
 const recoveryDraft={day:recoveryDay,party:4,name:'Cliente QA',voucher:'old-voucher'};
 st.bookingDraft=recoveryDraft;st.bookingSlots=[{starts_at:b.starts_at}];
 await gd.refreshBookingDraft();check(st.bookingVenue?.id==='v1'&&st.bookingDraft.day===recoveryDay&&st.bookingDraft.party===4&&st.bookingDraft.name==='Cliente QA'&&st.bookingDraft.voucher===''&&st.bookingSlots===null,'refresh keeps draft but clears old slot and voucher');
 let callsRecovery=0;gd.setMock({rpc:async(n,p)=>{callsRecovery++;return p.p_action==='list'?{data:[b]}:p.p_action==='catalog'?{error:{message:'OFFLINE'}}:{data:[]}}});
 await gd.refreshBookingDraft();check(st.bookingVenue?.bookingRefreshBlocked===true&&st.bookingDraft.party===4&&st.bookingSlots===null&&app.innerHTML.includes('La bozza resta disponibile')&&!app.innerHTML.includes('id="booking-create-form"'),'catalog failure preserves blocked draft without submit form');
 gd.events();const beforeRecovery=callsRecovery;await handlers.submit({preventDefault(){},target:{id:'booking-create-form',elements:{}},submitter:{value:'slots'}});check(callsRecovery===beforeRecovery&&toast.textContent.includes('Disponibilità del locale non verificata'),'blocked draft cannot submit forged form');
 gd.setMock({rpc:async(n,p)=>p.p_action==='list'?{data:[b]}:p.p_action==='catalog'?{data:[{...venue,max_party:2}]}:{data:[]}});
 await gd.refreshBookingDraft();check(st.bookingVenue?.id==='v1'&&!st.bookingVenue.bookingRefreshBlocked&&st.bookingDraft.party===2&&st.bookingDraft.day===recoveryDay&&st.bookingSlots===null,'restored catalog revalidates party and requires fresh slots');
 st.bookingSlots=[{starts_at:b.starts_at}];gd.setMock({rpc:async()=>({error:{message:'OFFLINE'}})});let failedRecovery=false;try{await gd.refreshBookingDraft()}catch{failedRecovery=true}
 check(failedRecovery&&st.bookingVenue?.bookingRefreshBlocked&&st.bookingDraft.day===recoveryDay&&st.bookingSlots===null&&!st.busy,'primary refresh failure keeps draft and blocks old availability');
 gd.setMock({rpc:async(n,p)=>p.p_action==='list'?{data:[b]}:{data:[]}});
 await gd.refreshBookingDraft();check(st.bookingVenue?.bookingRefreshBlocked&&st.bookingDraft.day===recoveryDay&&!app.innerHTML.includes('id="booking-create-form"'),'venue removed from fresh catalog cannot receive draft');

 gd.setMock({rpc:async(n,p)=>p.p_action==='list'?{data:[b]}:p.p_action==='catalog'?{data:[venue]}:{error:{message:'OFFLINE'}}});
 await gd.openBookings(false,'v1');

 check(app.innerHTML.includes('gd-reservation-progress')&&app.innerHTML.includes('aria-current="step"')&&app.innerHTML.includes('Data e persone'),'booking progress exposes active step');
 const origDir=st.discoveryDirectory,origCatalog=st.bookingCatalog,origVenue=st.bookingVenue;
 st.bookingVenue=null;st.discoveryDirectory=[{...venue,published:true,photos:['data:image/jpeg;base64,/9j/AAAA']},{id:'v2',name:'Locale <B>',city:'Garda',published:false,photos:['data:image/jpeg;base64,/9j/BBBB']},{id:'v3',name:'Locale <C>',city:'Affi',published:true,photos:['javascript:alert(1)']}];st.bookingCatalog=[venue];gd.render();
 check(app.innerHTML.includes('gd-explore-photo')&&app.innerHTML.includes('data:image/jpeg;base64,/9j/AAAA'),'published public directory cover is rendered');
 check(!app.innerHTML.includes('data:image/jpeg;base64,/9j/BBBB')&&!app.innerHTML.includes('javascript:alert(1)')&&app.innerHTML.includes('gd-explore-cover-empty'),'unpublished photo hidden and invalid cover replaced by brand fallback');
 check(!app.innerHTML.includes('Locale &lt;B&gt;'),'explicitly unpublished venue is absent from public directory');
 check(app.innerHTML.includes('Locale &lt;C&gt;')&&app.innerHTML.includes('aria-label="Salva nei preferiti Locale &lt;C&gt;"'),'venue and favorite accessible name safely escaped');
 check((app.innerHTML.match(/data-action="booking-select"/g)||[]).length===1,'only bookable locale receives reservation action');
 st.discoveryDirectory=origDir;st.bookingCatalog=origCatalog;st.bookingVenue=origVenue;gd.render();
 const form={elements:{day:{value:'2026-11-29'},party:{value:'4'},name:{value:'Cliente A'},voucher:{value:''}}};
 st.bookingDraft={day:'2026-11-28',party:2,name:'Cliente A',voucher:''};st.bookingSlots=[{starts_at:b.starts_at,label:'20:00'}];
 gd.invalidateBookingSlots(form);check(st.bookingSlots===null&&st.bookingDraft.party===4&&st.bookingDraft.day==='2026-11-29'&&app.innerHTML.includes('Vedi disponibilità'),'changed date and party clear stale slots');
 Object.assign(st,{user:{id:'m1',email:'m1@example.invalid',email_confirmed_at:'2026-01-01'},profile:{id:'m1',nickname:'Gestore',customer_code:'GD-M'},side:'merchant',restaurants:[venue],merchantLicense:{is_usable:true},view:'app',bookingAgendaPanel:'service'});
 gd.setMock({rpc:async(n,p)=>p.p_action==='list'&&n==='gooddiner_bookings'?{data:[b]}:p.p_action==='settings_get'?{data:{enabled:true,max_party:6}}:{error:{message:'OFFLINE'}}});
 await gd.openBookings(true);check(st.bookings.length===1&&st.bookingPartial&&app.innerHTML.includes('L’agenda caricata resta consultabile'),'merchant agenda survives optional failures');
 let release;gd.setMock({rpc:async(n,p)=>p.p_action==='list'?{data:[b]}:new Promise(r=>{if(!release)release=[];release.push(r)})});
 const pending=gd.openBookings(true);for(let i=0;i<8;i++)await Promise.resolve();
 if(!release)throw Error('pending requests missing');st.user={id:'other'};st.bookings=[];gd.bump();release.forEach(r=>r({data:{}}));await pending;check(st.bookings.length===0,'stale account data rejected');
 // Reproduce two overlapping agenda loads; the older response must not clear the new spinner.
 Object.assign(st,{user:{id:'c1',email:'c1@example.invalid',email_confirmed_at:'2026-01-01'},profile:{id:'c1',nickname:'Cliente A',customer_code:'GD-A'},side:'customer',restaurants:[venue],view:'app',bookingCatalog:[],bookings:[]});
 gd.bump();
 const pendingLists=[];let optionalCalls=0;
 gd.setMock({rpc:async(n,p)=>{if(n==='gooddiner_bookings'&&p.p_action==='list'&&p.p_payload.scope==='active')return new Promise(resolve=>pendingLists.push(resolve));optionalCalls++;return {data:p.p_action==='catalog'?[venue]:[]};}});
 const older=gd.openBookings(false,'v1'),newer=gd.openBookings(false);
 check(pendingLists.length===2,'two active loads are pending');
 pendingLists[0]({data:[b]});await older;
 check(st.busy===true,'superseded load cannot unlock latest load');
 check(optionalCalls===0,'superseded primary response does not trigger secondary queries');
 pendingLists[1]({data:[]});await newer;
 check(st.busy===false&&st.bookingVenue===null,'latest request owns resulting view and releases lock');
 const previous=gd.openBookings(false),next=gd.openBookings(false);
 pendingLists[2]({error:{message:'OFFLINE'}});await previous;
 check(st.busy===true,'superseded error does not unlock or propagate');
 pendingLists[3]({data:[]});await next;
 check(st.busy===false,'latest request completes after stale failure');
 const failing=gd.openBookings(false);pendingLists[4]({error:{message:'OFFLINE'}});
 let propagated=false;try{await failing}catch{propagated=true;}
 check(propagated&&st.busy===false,'current failure is visible and unlocks');
 // Exercise the real status mutation controller with deterministic deferred RPCs.
 const statusCode=source.slice(source.indexOf('  async function runBookingStatusChange('),source.indexOf('  async function bookingRPC('));
 const setup=new Function('source',`
 let accountLoadGeneration=1,venueScopeGeneration=1,venue={id:'v1'},resolve,reject,releaseReload;
 const state={user:{id:'m1'},side:'merchant',bookingPageRequest:0,busy:false};
 const notices=[],calls=[],reloads=[];
 const verifiedRestaurant=()=>venue,busy=flag=>{state.busy=flag},toast=x=>notices.push(x);
 const rpc=(action,payload)=>{calls.push({action,payload});return new Promise((a,b)=>{resolve=a;reject=b});};
 const bookingRPC=rpc,roomRPC=rpc;
 const openBookings=async merchant=>{state.bookingPageRequest++;reloads.push(merchant);if(releaseReload)await releaseReload;};
 const invoke=eval('(function(){'+source+';return runBookingStatusChange;})()');
 return {state,invoke,notices,calls,reloads,resolve:x=>resolve(x),reject:e=>reject(e),venue:id=>{venue={id}},bump:()=>{accountLoadGeneration++},deferReload:p=>{releaseReload=p},bumpScope:()=>venueScopeGeneration++};
 `);
 for(const transition of ['account','venue','generation','role','scope','newer-load']){
  const t=setup(statusCode),pending=t.invoke('cancel','b1');
  if(transition==='account')t.state.user={id:'m2'};
  if(transition==='venue')t.venue('v2');
  if(transition==='generation')t.bump();
  if(transition==='role')t.state.side='customer';
  if(transition==='scope')t.bumpScope();
  if(transition==='newer-load')t.state.bookingPageRequest++;
  t.resolve({});await pending;
  check(!t.notices.length&&!t.reloads.length&&t.state.busy,'stale mutation ignored: '+transition);
 }
 const t=setup(statusCode);t.state.side='customer';const cancel=t.invoke('cancel','b1');t.resolve({});await cancel;
 check(t.calls[0].action==='cancel'&&t.reloads[0]===false&&t.notices[0]==='Prenotazione annullata.'&&!t.state.busy,'customer cancellation confirms and reloads');
 await t.invoke('confirm','b1');check(t.calls.length===1,'customer cannot invoke merchant status operation');
 const m=setup(statusCode);const arrive=m.invoke('arrive','b1');m.resolve({});await arrive;
 check(m.calls[0].payload.booking_id==='b1'&&m.reloads[0]===true&&m.notices[0]==='Arrivo registrato.','merchant arrival confirmation');
 const redeem=setup(statusCode),redeeming=redeem.invoke('redeem','b1');redeem.resolve({});await redeeming;check(redeem.notices[0].includes('da verificare')&&!redeem.notices[0].includes('undefined'),'unknown discount receipt never instructs cashier to apply discount');
 const n=setup(statusCode);const noShow=n.invoke('no_show','b1',true);n.resolve({});await noShow;
 check(n.calls[0].payload.without_notice===true&&n.notices[0].includes('Assenza registrata'),'preserve absence consent-dependent action payload');
 const stale=setup(statusCode),staleFailure=stale.invoke('cancel','b1');stale.venue('v2');stale.reject(Error('old error'));await staleFailure;
 check(!stale.notices.length&&!stale.reloads.length&&stale.state.busy,'old mutation failure does not disrupt new context');
 const failure=setup(statusCode),activeFailure=failure.invoke('cancel','b1');failure.reject(Error('current error'));let failed=false;try{await activeFailure}catch(e){failed=e.message==='current error';}
 check(failed&&!failure.state.busy,'current error still propagates and unlocks');
 const reload=setup(statusCode);let releaseReload;reload.deferReload(new Promise(r=>releaseReload=r));const during=reload.invoke('cancel','b1');reload.resolve({});await Promise.resolve();await Promise.resolve();reload.venue('v2');releaseReload();await during;
 check(reload.reloads.length===1&&!reload.notices.length&&reload.state.busy,'venue change during agenda refresh suppresses old notification');
 const afterWrite=setup(statusCode);afterWrite.deferReload(Promise.reject(Error('offline')));const saved=afterWrite.invoke('confirm','b1');afterWrite.resolve({});await saved;check(afterWrite.state.bookingPartial&&afterWrite.notices[0].includes('Operazione registrata')&&!afterWrite.state.busy,'saved booking followed by refresh failure is not reported as failed write');
 const validationStart=source.indexOf('  function validatedBookingRows('),validationEnd=source.indexOf('\n  function ',validationStart+5);
 const pollCode=source.slice(validationStart,validationEnd)+'\n'+source.slice(source.indexOf('  let agendaPoll=null;'),source.indexOf('  async function loadBookingPage('));
 const pollSetup=new Function('source',`
 const BOOKING_PAGE_SIZE=50,params={mode:'merchant',restaurant_id:'v1',scope:'service',day:'',status:'all',query:'',page_size:51};let accountLoadGeneration=1,venue={id:'v1'},resolve,reject,expanded=false,editing=false,now=100000;class Date extends globalThis.Date{static now(){return now}};
 const state={user:{id:'m1'},side:'merchant',view:'booking-merchant',bookingAgendaPanel:'service',bookingPageRequest:1,bookingPage:{params,more:false},bookings:[],busy:false};
 const status={textContent:''},document={hidden:false,activeElement:{closest:()=>editing},querySelector:()=>expanded,getElementById:()=>status},sb={},navigator={onLine:true};
 const calls=[],renders=[],pending=[];const verifiedRestaurant=()=>venue,bookingPageParams=()=>({...params,restaurant_id:venue.id}),bookingClock=()=> '20:00',render=()=>renders.push(1);
 const bookingRPC=(action,payload)=>{calls.push(payload);return new Promise((a,b)=>{resolve=a;reject=b;pending.push(a);});};
 const acceptBookingPage=(data,p)=>{state.bookings=data.slice(0,50);state.bookingPage={params:p,more:data.length>50};};
 const invoke=eval('(function(){'+source+';return refreshLiveAgenda;})()');
 return {state,invoke,status,document,calls,renders,resolve:x=>resolve(x),reject:e=>reject(e),venue:id=>venue={id},bump:()=>accountLoadGeneration++,editing:x=>editing=x,expanded:x=>expanded=x,pending,advance:ms=>now+=ms,navigator};
 `);
 const row={id:'b1',restaurant_id:'v1',starts_at:'2027-01-03T19:00:00Z',status:'pending',party:9};
 const live=pollSetup(pollCode);const liveRequest=live.invoke();await live.invoke();check(live.calls.length===1,'live agenda suppresses concurrent refresh');live.resolve([row]);await liveRequest;check(live.state.bookings[0].id==='b1'&&live.renders.length===1&&live.status.textContent.includes('20:00'),'live agenda accepts scoped new booking');
 const stalled=pollSetup(pollCode),oldPoll=stalled.invoke();stalled.advance(61000);const replacement=stalled.invoke();check(stalled.calls.length===2,'stalled agenda read can be superseded');stalled.pending[0]([{...row,id:'obsolete'}]);await oldPoll;check(!stalled.state.bookings.length,'obsolete agenda read cannot update page');stalled.pending[1]([row]);await replacement;check(stalled.state.bookings[0].id==='b1','replacement agenda read succeeds');
 const scoped=pollSetup(pollCode),previousPoll=scoped.invoke();scoped.bump();const scopedPoll=scoped.invoke();check(scoped.calls.length===2,'previous session agenda read does not block current session');scoped.pending[0]([{...row,id:'obsolete'}]);await previousPoll;scoped.pending[1]([row]);await scopedPoll;check(scoped.state.bookings[0].id==='b1','current session owns agenda results');
 const detectedFn=new Function(pollCode.slice(pollCode.indexOf('  function newlyVisibleOnlineBookings('),pollCode.indexOf('  function agendaPollEligible('))+'return newlyVisibleOnlineBookings;')();check(detectedFn([row],[row,{...row,id:'b2',source:'online'},{...row,id:'b3',source:'phone'},{...row,id:'b4',source:'online',status:'cancelled'}]).map(b=>b.id).join(',')==='b2','sound candidate only newly visible active online booking');check(live.status.textContent.includes('Aggiornata alle'),'audio off does not interrupt refresh');
 const soundCode=pollCode.slice(pollCode.indexOf('  let agendaSound=null;'),pollCode.indexOf('  function newlyVisibleOnlineBookings('));
 const store=new Map(),storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};let starts=0,closes=0;const audioState={user:{id:'m1'},side:'merchant',view:'app',section:'profile',profilePanel:'notifications'};
 class FakeAudio{constructor(){this.state='suspended';}async resume(){starts++;this.state='running';}close(){closes++;this.state='closed';}}
 const prefs=new Function('state','window','verifiedRestaurant','render',soundCode+'return {agendaSoundWanted,setAgendaSoundWanted,agendaSoundEnabled,unlockAgendaSound,stopAgendaSound,toggleAgendaSound};')(audioState,{localStorage:storage,AudioContext:FakeAudio},()=>({id:'v1'}),()=>{});
 check(prefs.agendaSoundWanted()&&!prefs.agendaSoundEnabled(),'default sound preference on before browser gesture');
 await prefs.unlockAgendaSound();check(prefs.agendaSoundEnabled()&&starts===1,'gesture unlock enables audio');
 prefs.toggleAgendaSound();check(!prefs.agendaSoundWanted()&&!prefs.agendaSoundEnabled()&&closes===1&&store.get('gd_agenda_sound:m1')==='off','profile opt-out persists and closes audio');
 await prefs.unlockAgendaSound();check(starts===1,'opt-out prevents automatic restart');
 audioState.user.id='m2';check(prefs.agendaSoundWanted(),'preference isolated between accounts');audioState.user.id='m1';check(!prefs.agendaSoundWanted(),'previous account preference retained');
 const reloaded=new Function('state','window','verifiedRestaurant','render',soundCode+'return agendaSoundWanted;')(audioState,{localStorage:storage},()=>({id:'v1'}),()=>{});check(!reloaded(),'opt-out survives reload');
 audioState.section='merchant';prefs.toggleAgendaSound();check(!prefs.agendaSoundWanted(),'settings action rejected outside profile');
 audioState.section='profile';audioState.profilePanel='account';prefs.toggleAgendaSound();check(!prefs.agendaSoundWanted(),'sound setting blocked outside notifications panel');audioState.profilePanel='notifications';prefs.toggleAgendaSound();await Promise.resolve();check(prefs.agendaSoundWanted()&&store.get('gd_agenda_sound:m1')==='on','profile re-enable persists');
 const unchanged=live.invoke();live.resolve([row]);await unchanged;check(live.renders.length===1,'unchanged agenda does not rerender');
 for(const change of [h=>h.venue('v2'),h=>h.bump(),h=>h.state.bookingPageRequest++,h=>h.state.busy=true,h=>h.editing(true),h=>h.document.hidden=true,h=>h.state.view='app',h=>h.expanded(true)]){const h=pollSetup(pollCode),p=h.invoke();change(h);h.resolve([row]);await p;check(!h.state.bookings.length&&!h.renders.length,'stale or interrupted agenda refresh ignored');}
 const offlinePoll=pollSetup(pollCode);offlinePoll.navigator.onLine=false;await offlinePoll.invoke();check(offlinePoll.calls.length===0,'offline agenda makes no automatic request');offlinePoll.navigator.onLine=true;const backOnline=offlinePoll.invoke();offlinePoll.navigator.onLine=false;offlinePoll.resolve([row]);await backOnline;check(!offlinePoll.state.bookings.length,'agenda response ignored after going offline');offlinePoll.navigator.onLine=true;const freshOnline=offlinePoll.invoke();offlinePoll.resolve([row]);await freshOnline;check(offlinePoll.state.bookings[0].id==='b1','agenda resumes on reconnection');
 const bad=pollSetup(pollCode),badRequest=bad.invoke();bad.resolve([{...row,restaurant_id:'v2'}]);await badRequest;check(!bad.state.bookings.length&&bad.status.textContent.includes('non riuscito'),'foreign venue response rejected');
 const off=pollSetup(pollCode),offRequest=off.invoke();off.reject(Error('offline'));await offRequest;check(off.status.textContent.includes('non riuscito'),'offline keeps previous rows');
 const editing=pollSetup(pollCode);editing.state.registerForm=true;await editing.invoke();check(!editing.calls.length,'manual register form blocks polling');editing.state.registerForm=false;editing.state.bookings=Array.from({length:51},(_,i)=>({...row,id:String(i)}));await editing.invoke();check(!editing.calls.length,'expanded history protected from polling');
 // Validate actual slot filtering against the Rome calendar and invalidation on edits.
 // A browser-like observer harness exercises the actual lazy cover queue, not merely the renderer.
 const coverStart=source.indexOf('  let discoveryCoverScope='),coverEnd=source.indexOf('  function clearDiscoveryMap(',coverStart);
 check(coverStart>=0&&coverEnd>coverStart,'lazy cover controller available');
 const coverHarness=new Function('code',`
 let accountLoadGeneration=1,sb={};
 const state={user:{id:'u1'},side:'customer',view:'booking-customer',customerBookingTab:'discover',bookingVenue:null,discoveryDirectory:['a','b','c','d'].map(id=>({id,name:'Locale '+id}))};
 const calls=[],observers=[],painted=[],nodes=state.discoveryDirectory.map(r=>({dataset:{gdCover:r.id},isConnected:true,replaceWith(img){this.isConnected=false;painted.push({id:r.id,src:img.src});}}));
 const out={querySelectorAll:()=>nodes};
 const document={getElementById:id=>({querySelector:()=>nodes.find(n=>'gd-discovery-place-'+n.dataset.gdCover===id)}),createElement:()=>({addEventListener(n,f){this.load=f;},set src(v){this.value=v;this.load?.();},get src(){return this.value;}})};
 const window={IntersectionObserver:class{constructor(cb){this.cb=cb;this.nodes=[];observers.push(this);}observe(n){this.nodes.push(n);}unobserve(){}disconnect(){}show(){this.cb(this.nodes.map(target=>({target,isIntersecting:true})));}}};
 const discoveryPublicIndex=rows=>new Map(rows.map(x=>[x.id,x]));
 const discoveryCoverFromPage=(page,id)=>page?.id===id&&page.published===true?page.photos[0]:'';
 const venuePageRPC=(id,action)=>new Promise(resolve=>calls.push({id,action,resolve}));
 const readWithDeadline=task=>task();
 const api=eval('(function(){'+code+';return {mountDiscoveryCovers,resetDiscoveryCovers};})()');
 return {state,calls,observers,painted,out,api,bump:()=>accountLoadGeneration++};
 `)(source.slice(coverStart,coverEnd));
 const hCover=coverHarness;
 hCover.api.mountDiscoveryCovers(hCover.out);check(hCover.calls.length===0,'no editorial downloads before cards become visible');
 hCover.observers[0].show();check(hCover.calls.length===2&&hCover.calls.every(x=>x.action==='read'),'at most two authorized cover reads in flight');
 hCover.observers[0].show();check(hCover.calls.length===2,'duplicate observer events do not duplicate requests');
 hCover.calls[0].resolve({id:'a',published:true,photos:['data:image/jpeg;base64,/9j/AAAA']});await Promise.resolve();await Promise.resolve();
 check(hCover.painted.length===1&&hCover.painted[0].id==='a'&&hCover.calls.length===3,'published cover painted and next request queued');
 hCover.calls[1].resolve({id:'b',published:false,photos:['data:image/jpeg;base64,/9j/BBBB']});await Promise.resolve();await Promise.resolve();
 check(hCover.painted.length===1&&hCover.calls.length===4,'unpublished cover keeps brand fallback');
 hCover.bump();hCover.state.user={id:'u2'};hCover.api.resetDiscoveryCovers();hCover.calls[2].resolve({id:'c',published:true,photos:['data:image/jpeg;base64,/9j/CCCC']});hCover.calls[3].resolve({id:'d',published:true,photos:['data:image/jpeg;base64,/9j/DDDD']});await Promise.resolve();await Promise.resolve();
 check(hCover.painted.length===1&&hCover.calls.length===4,'stale cover responses cannot paint or queue after account switch');
 const partnerStart=source.indexOf('  async function partnerRPC('),partnerEnd=source.indexOf('  function partnerBadge(',partnerStart);
 const deadlineCode=source.slice(source.indexOf('  function readWithDeadline('),source.indexOf('  async function marketingRPC('));
 const setupPartner=new Function('code',`
 let accountLoadGeneration=1,venueScopeGeneration=1,venue={id:'a'},resolve;
 const state={user:{id:'u'},side:'merchant',marketingPartner:{published:false},launchStatus:{published:false,online:'active'}};
 const calls=[],verifiedRestaurant=()=>venue,sb={rpc:(action,payload)=>{calls.push(payload);return new Promise(r=>resolve=r)}};
 const invoke=eval('(function(){'+code+';return partnerRPC;})()');
 return {state,invoke,calls,resolve:x=>resolve(x),switchVenue:()=>{venue={id:'b'};accountLoadGeneration++;},bumpScope:()=>venueScopeGeneration++};
 `);
 let partner=setupPartner(deadlineCode+source.slice(partnerStart,partnerEnd)),publish=partner.invoke('publish',{p_publish:true});
 partner.resolve({data:{published:true}});await publish;check(partner.state.marketingPartner.published&&partner.state.launchStatus.published&&partner.state.launchStatus.online==='active','publication receipt synchronizes onboarding without changing reception');
 partner=setupPartner(deadlineCode+source.slice(partnerStart,partnerEnd));publish=partner.invoke('publish',{p_publish:true});partner.resolve({data:{published:false}});let rejectedPublication=false;try{await publish}catch{rejectedPublication=true}check(rejectedPublication&&!partner.state.marketingPartner.published,'mismatched publication response never reports success');
 partner=setupPartner(deadlineCode+source.slice(partnerStart,partnerEnd));publish=partner.invoke('publish',{p_publish:true});partner.switchVenue();partner.resolve({data:{published:true}});let stalePublication=false;try{await publish}catch{stalePublication=true}check(stalePublication&&!partner.state.marketingPartner.published,'late publication response cannot change another venue');
 const marketingStart=source.indexOf('  async function marketingRPC('),marketingEnd=source.indexOf('  async function marketingCustomer(',marketingStart);
 const setupMarketing=new Function('code',`
 let accountLoadGeneration=1,venueScopeGeneration=1,venue={id:'a'},resolve;
 const state={user:{id:'u'},side:'merchant',marketingData:{pending:[]}};
 const calls=[],verifiedRestaurant=()=>venue,sb={rpc:(action,payload)=>{calls.push(payload);return new Promise(r=>resolve=r)}};
 const invoke=eval('(function(){'+code+';return marketingRPC;})()');
 return {state,invoke,calls,resolve:x=>resolve(x),switchVenue:()=>{venue={id:'b'};accountLoadGeneration++;},bumpScope:()=>venueScopeGeneration++};
 `);
 let kit=setupMarketing(deadlineCode+source.slice(marketingStart,marketingEnd)),loadKit=kit.invoke('stats');kit.resolve({data:null});let badKit=false;try{await loadKit}catch{badKit=true}check(badKit&&Array.isArray(kit.state.marketingData.pending),'invalid marketing data cannot overwrite last valid state');
 kit=setupMarketing(deadlineCode+source.slice(marketingStart,marketingEnd));loadKit=kit.invoke('stats');kit.switchVenue();kit.resolve({data:{logo:'stale'}});let staleKit=false;try{await loadKit}catch{staleKit=true}check(staleKit&&!kit.state.marketingData.logo,'marketing response cannot cross venue scope');
 partner=setupPartner(deadlineCode+source.slice(partnerStart,partnerEnd));publish=partner.invoke('publish',{p_publish:true,p_restaurant:'foreign',p_action:'stats'});check(partner.calls[0].p_restaurant==='a'&&partner.calls[0].p_action==='publish','partner payload cannot override active venue or action');partner.bumpScope();partner.resolve({data:{published:true}});try{await publish;check(false,'stale partner scope rejected');}catch{check(!partner.state.marketingPartner.published,'stale partner scope rejected');}
 kit=setupMarketing(deadlineCode+source.slice(marketingStart,marketingEnd));loadKit=kit.invoke('stats',{p_restaurant:'foreign',p_action:'assets'});check(kit.calls[0].p_restaurant==='a'&&kit.calls[0].p_action==='stats','marketing payload cannot override active venue or action');kit.bumpScope();kit.resolve({data:{logo:'stale'}});try{await loadKit;check(false,'stale marketing scope rejected');}catch{check(!kit.state.marketingData.logo,'stale marketing scope rejected');}
 const resultsStart=source.indexOf('  function marketingCount('),resultsEnd=source.indexOf('  async function marketingImage(',resultsStart);
 const mState={marketingData:{registrations:null,qualified:'bad',confirmed_requests:0},marketingPartner:null};
 const mk=new Function('state','e','date','button','notice',source.slice(resultsStart,resultsEnd)+'return {marketingResults,marketingPendingRows,marketingPending,marketingRequestActive};')(mState,String,String,(label)=>label,String);
 check(mk.marketingResults().includes('Da verificare')&&!mk.marketingResults().includes('Livello massimo')&&!mk.marketingResults().includes('NaN'),'unknown marketing stats do not become zero or maximum rank');
 check(mk.marketingPendingRows({pending:[]})?.length===0,'valid empty presence list distinct from unknown');
 check(mk.marketingPendingRows({pending:[null]})===null&&mk.marketingPendingRows({pending:[{id:'a',nickname:'x',requested_at:'bad'}]})===null,'malformed presence list fails closed');
 const req={id:'a',nickname:'x',requested_at:'2026-12-17T10:00:00Z'};check(mk.marketingPendingRows({pending:[req,req]})===null,'duplicate presence requests fail closed');
 const mkNow=Date.parse('2026-12-17T10:29:59Z');check(mk.marketingRequestActive(req,mkNow),'presence request still within 30 minutes');
 check(!mk.marketingRequestActive(req,mkNow+1000),'presence expires at 30 minute boundary');
 check(!mk.marketingRequestActive({...req,requested_at:'bad'},mkNow)&&!mk.marketingRequestActive(req,mkNow-30*60000),'invalid or future request not actionable');
 check(mk.marketingPending().includes('Richieste non disponibili')&&!mk.marketingPending().includes('Nessuna richiesta in attesa'),'unavailable presence list never shows misleading empty state');
 const rangeStart=source.indexOf('  function validReportRange('),rangeEnd=source.indexOf('  function managerReportView(',rangeStart);
 const validRange=new Function(source.slice(rangeStart,rangeEnd)+'return validReportRange;')();
 check(validRange('2026-12-01','2026-12-17')&&!validRange('2026-12-17','2026-12-01')&&!validRange('2026-02-30','2026-03-01'),'report range rejects inverted and nonexistent dates');
 const percentStart=source.indexOf('  function reportPercent('),percentEnd=source.indexOf('  function validReportRange(',percentStart),countStart=source.indexOf('  function marketingCount('),countEnd=source.indexOf('  function marketingResults(',countStart);
 const percent=new Function(source.slice(countStart,countEnd)+source.slice(percentStart,percentEnd)+'return reportPercent;')();
 check(percent(false,10)==='—'&&percent(' ',10)==='—'&&percent(11,10)==='—'&&percent(0,10)!=='—','report rates reject invalid values without mislabeling zero');

 {
 const acceptStart=source.indexOf("if(form.id.startsWith('online-accept-'))"),acceptEnd=source.indexOf("if(form.id==='register-auto-form')",acceptStart);
 const acceptCode=source.slice(acceptStart,acceptEnd);
 const acceptHarness=new Function('code',`
 let accountLoadGeneration=1,answer={status:'confirmed'},failure=false,swap=false;
 const state={user:{id:'u'},side:'customer',bookingCatalog:[],onlineWait:[{id:'w'}],customerBookingTab:'wait'},messages=[],calls=[];
 const form={id:'online-accept-w',dataset:{id:'w'},elements:{}},activeOnlineWait=()=>({restaurant_id:'a'}),ownVouchers=()=>[],render=()=>{},toast=m=>messages.push(m);
 const insightRPC=async(action,payload)=>{calls.push({action,payload});return answer;},refresh=async()=>{accountLoadGeneration++;if(swap)state.user={id:'other'};},openBookings=async()=>{if(failure)throw Error('offline');};
 const invoke=eval('(async function(){'+code+'})');
 return {state,invoke,messages,calls,answer:v=>answer=v,failure:()=>failure=true,swap:()=>swap=true};
 `);
 const accepted=acceptHarness(acceptCode);accepted.failure();await accepted.invoke();check(accepted.calls.length===1&&accepted.state.onlineWait===null&&accepted.state.bookingPartial&&accepted.messages[0].includes('Non ripetere'),'accepted wait offer with failed refresh avoids duplicate acceptance');
 const uncertain=acceptHarness(acceptCode);uncertain.answer(null);await uncertain.invoke();check(uncertain.messages[0].includes('non verificato')&&uncertain.state.customerBookingTab==='history','missing wait acceptance receipt never claims confirmation');
 const swapped=acceptHarness(acceptCode);swapped.swap();await swapped.invoke();check(!swapped.messages.length,'wait acceptance does not show success to different account');
 }
 const claimStart=source.indexOf('  function validateDinerPassToken('),claimEnd=source.indexOf('  async function voidVisit(',claimStart);
 const setupClaim=new Function('code',`
 let accountLoadGeneration=1,venueScopeGeneration=1,reputationSharingEnabled=true,reputationTimer;
 const state={user:{id:'m1'},side:'merchant',merchantLicense:{is_usable:true}},notices=[],calls=[];
 const document={hidden:false},verifiedRestaurant=()=>({id:'v1'}),clearSharedReputation=()=>{},resetScanner=()=>{},refresh=async()=>{accountLoadGeneration++;return false;},toast=x=>notices.push(x),render=()=>{},setTimeout=()=>0;
 const sb={rpc:async(n)=>{calls.push(n);return {data:[{guest_nickname:'QA',visit_id:'v'}]}}};
 const invoke=eval('(function(){'+code+';return claim;})()');
 return {invoke,notices,calls};
 `);
 const checkin=setupClaim(source.slice(claimStart,claimEnd));await checkin.invoke('GD1:00000000-1111-4222-8333-444444444444');
 check(checkin.calls.length===1&&checkin.notices[0].includes('Presenza registrata')&&checkin.notices[0].includes('Registro non aggiornato'),'successful checkin with partial refresh does not invite rescan or shared lookup');
 const cameraStart=source.indexOf('  async function startCamera()'),cameraEnd=source.indexOf('  function openScanner(',cameraStart);
 const setupCamera=new Function('code',`
 let cameraGeneration=0,scannerOpen=true,lockedScan=false,scanStream=null,scanTimer=null,detector=null,rejectedScanToken='',rejectedScanUntil=0;
 const state={busy:false},calls=[],streams=[],videos=[],timers=[],help={textContent:''},claims=[];
 const camera={innerHTML:'',querySelector:()=>videos.at(-1)};
 const document={hidden:false,getElementById:id=>id==='camera'?camera:help};
 const navigator={mediaDevices:{getUserMedia:async()=>{const stream={stopped:false,getTracks(){return [{stop:()=>{this.stopped=true}}]}};streams.push(stream);return stream;}}};
 const window={BarcodeDetector:class{detect(){return new Promise(resolve=>calls.push(resolve));}}};
 const setTimeout=fn=>{timers.push(fn);return timers.length;},clearTimeout=()=>{},claim=async value=>{claims.push(value)},toast=()=>{};
 const api=eval('(function(){'+code+';return {startCamera};})()');
 const play=()=>{let resolve;videos.push({play:()=>new Promise(r=>resolve=r)});return ()=>resolve()};
 return {api,play,streams,calls,timers,claims,state};
 `);
 const cam=setupCamera(source.slice(cameraStart,cameraEnd)),finishA=cam.play(),camA=cam.api.startCamera();await Promise.resolve();await Promise.resolve();
 const finishB=cam.play(),camB=cam.api.startCamera();await Promise.resolve();await Promise.resolve();finishB();await camB;finishA();await camA;
 check(cam.streams[0].stopped&&!cam.streams[1].stopped,'late video play cannot stop newer camera stream');
 cam.state.busy=true;cam.calls[0]([{rawValue:'GD1:00000000-1111-4222-8333-444444444444'}]);await Promise.resolve();await Promise.resolve();
 check(cam.claims.length===0&&cam.timers.length>0,'camera result cannot submit while manual action is busy');
 const slotStart=source.indexOf('  function bookingFutureSlots('),slotEnd=source.indexOf('  function bookingDraftFrom(',slotStart);
 const rome=source.match(/const romeDay=.*?;\n/)?.[0];
 check(slotStart>=0&&slotEnd>slotStart&&!!rome,'slot validation helpers available');
 const slotState={customerBookingEdit:{id:'b1',day:'2027-01-02',party:2,slots:[{starts_at:'2027-01-02T18:00:00Z'}]}};
 let renders=0;
 const helpers=new Function('state','render',rome+source.slice(slotStart,slotEnd)+'return {bookingFutureSlots,validatedBookingSlots,validBookingSelection,invalidateBookingEditSlots,romeDay};')(slotState,()=>renders++);
 const {bookingFutureSlots,validatedBookingSlots,validBookingSelection,invalidateBookingEditSlots,romeDay}=helpers;
 const now=Date.parse('2027-01-02T10:00:00Z'),day='2027-01-02';
 const slots=bookingFutureSlots([null,{}, {starts_at:'invalid'}, {starts_at:'2027-01-02T09:00:00Z'}, {starts_at:'2027-01-02T10:00:00Z'}, {starts_at:'2027-01-02T23:30:00Z'}, {starts_at:'2027-01-02T20:00:00Z'}, {starts_at:'2027-01-02T18:00:00Z'}, {starts_at:'2027-01-02T19:00:00+01:00'}],day,now);
 check(slots.length===2,'reject malformed, expired, wrong Rome day and duplicate slots');
 check(slots[0].starts_at==='2027-01-02T18:00:00Z'&&slots[1].starts_at==='2027-01-02T20:00:00Z','sort available slots chronologically');
 check(bookingFutureSlots(null,day,now).length===0,'local slot filtering treats missing list as empty');
 check(bookingFutureSlots([{starts_at:'2027-01-02T10:14:59Z'},{starts_at:'2027-01-02T10:15:00Z'},{starts_at:'2027-01-02T10:30:00Z'}],day,now).length===2,'respect existing server 15-minute booking lead time');
 check(bookingFutureSlots([{starts_at:'2027-04-04T18:00:00Z'}],'2027-04-04',now).length===0,'slot beyond server 90-day window excluded');
 for(const malformed of [null,{},[null],[{starts_at:'invalid'}]]){let invalid=false;try{validatedBookingSlots(malformed,day,now);}catch(e){invalid=e.message.includes('Impossibile verificare');}check(invalid,'invalid server slot response cannot become a waitlist offer');}
 check(validatedBookingSlots([],day,now).length===0,'valid empty server list remains empty');
 check(validatedBookingSlots([{starts_at:'2027-01-02T18:00:00Z'}],day,now).length===1,'valid server slot accepted');
 check(bookingFutureSlots([{starts_at:'2027-07-02T22:15:00Z'}],'2027-07-03',Date.parse('2027-07-02T10:00:00Z')).length===1,'Rome summer midnight date handled');
 const today=romeDay(),tomorrow=romeDay(new Date(Date.now()+86400000));
 let accepted=true;try{validBookingSelection(today,1,8);validBookingSelection(tomorrow,8,8);validBookingSelection(tomorrow,9,30);}catch{accepted=false;}check(accepted,'valid parties including large group request accepted');
 for(const [date,party,max] of [['2027-02-30',2,30],[romeDay(new Date(Date.now()-86400000)),2,30],[romeDay(new Date(Date.now()+92*86400000)),2,30],[today,0,30],[today,2.5,30],[today,31,30],[today,9,8]]){
  let rejected=false;try{validBookingSelection(date,party,max);}catch{rejected=true;}check(rejected,'reject invalid selection '+date+'/'+party+'/'+max);
 }
 const original=slotState.customerBookingEdit;
 invalidateBookingEditSlots({dataset:{id:'other'},elements:{day:{value:day},party:{value:'4'}}});
 check(slotState.customerBookingEdit===original&&renders===0,'unrelated edit does not alter current draft');
 invalidateBookingEditSlots({dataset:{id:'b1'},elements:{day:{value:day},party:{value:'4'}}});
 check(slotState.customerBookingEdit!==original&&slotState.customerBookingEdit.party===4&&slotState.customerBookingEdit.slots===null&&renders===1,'party edit removes stale options and invalidates previous request identity');
 invalidateBookingEditSlots({dataset:{id:'b1'},elements:{day:{value:'2027-01-03'},party:{value:'4'}}});
 check(slotState.customerBookingEdit.day==='2027-01-03'&&slotState.customerBookingEdit.slots===null&&renders===2,'date edit removes stale options');
 // Filters and counters must correspond to the same loaded agenda, even after network errors.
 Object.assign(st,{user:{id:'m1',email:'m1@example.invalid',email_confirmed_at:'2026-01-01'},profile:{id:'m1',nickname:'Gestore',customer_code:'GD-M'},side:'merchant',restaurants:[venue],merchantLicense:{is_usable:true},view:'booking-merchant',bookingAgendaPanel:'service',bookingAgendaDay:'',bookingAgendaStatus:'all',bookingAgendaSearch:'',bookings:[b,{...b,id:'b2',booking_name:'Altro ospite',status:'pending',party:5}],bookingPage:null});
 gd.bump();const oldRows=st.bookings,oldRequest=st.bookingPageRequest;
 await gd.loadBookingPage(true);check(st.bookingPageRequest===oldRequest,'invalid load-more does not supersede in-flight request');
 st.bookingAgendaSearch='cliente';check(gd.agendaFilteredRows().length===1,'search narrows agenda rows');
 check(gd.merchantBookingView().includes('Filtri attivi')&&gd.merchantBookingView().includes('Azzera filtri'),'active filters and reset visible');
 check(/Da confermare<\/small><strong>0<\/strong>/.test(gd.merchantBookingView()),'summary excludes filtered-out pending row');
 st.bookingAgendaSearch='';
 gd.setMock({rpc:async()=>({error:{message:'OFFLINE'}})});
 let err;try{await gd.changeAgendaSelection({bookingAgendaStatus:'pending',bookingAgendaSearch:'Altro'});}catch(e){err=e;}
 check(!!err&&st.bookingAgendaStatus==='all'&&st.bookingAgendaSearch===''&&st.bookings===oldRows&&!st.busy,'failed filter restores selection and keeps loaded records');
 st.registerEdit='b1';st.registerForm=true;
 try{await gd.changeAgendaSelection({bookingAgendaPanel:'archive',bookingAgendaDay:'',registerEdit:null,registerForm:false});}catch{}
 check(st.bookingAgendaPanel==='service'&&st.registerEdit==='b1'&&st.registerForm===true,'failed archive switch restores previous form state');
 gd.setMock({rpc:async()=>({data:[oldRows[1]]})});
 await gd.changeAgendaSelection({bookingAgendaStatus:'pending',bookingAgendaSearch:'Altro'});
 check(st.bookingAgendaStatus==='pending'&&st.bookings.length===1&&gd.agendaFilteredRows()[0].id==='b2','successful filter updates visible list');
 check(/Da confermare<\/small><strong>1<\/strong>/.test(gd.merchantBookingView()),'summary reflects successful selection');
 // Successful HTTP transport is not proof of a valid list. Preserve the visible agenda.
 const retained=st.bookings,retainedPage=st.bookingPage;
 for(const malformed of [null,{},[{...b,restaurant_id:'v2'}],[{...b,starts_at:'invalid'}],[b,b]]){
  gd.setMock({rpc:async()=>({data:malformed})});
  let invalid=false;try{await gd.changeAgendaSelection({bookingAgendaStatus:'confirmed'});}catch{invalid=true;}
  check(invalid&&st.bookings===retained&&st.bookingPage===retainedPage&&st.bookingAgendaStatus==='pending'&&!st.busy,'invalid agenda response preserves previous list and filter');
  invalid=false;try{await gd.openBookings(true);}catch{invalid=true;}
  check(invalid&&st.bookings===retained&&st.bookingPage===retainedPage&&!st.busy,'invalid primary merchant response preserves loaded data');
 }
 const expandedRows=Array.from({length:51},(_,i)=>({...b,id:'page-'+i}));
 gd.setMock({rpc:async()=>({data:expandedRows})});await gd.loadBookingPage();
 const pageBefore=st.bookingPage,rowsBefore=st.bookings;
 gd.setMock({rpc:async()=>({data:[{...b,restaurant_id:'foreign'}]})});
 let badAppend=false;try{await gd.loadBookingPage(true);}catch{badAppend=true;}
 check(badAppend&&st.bookingPage===pageBefore&&st.bookings===rowsBefore&&!st.busy,'invalid next page preserves cursor and existing records');
 gd.setMock({rpc:async()=>({data:[]})});await gd.loadBookingPage();
 check(st.bookings.length===0&&!st.bookingPage.more&&!st.busy,'valid empty agenda still clears previous records');
 Object.assign(st,{user:{id:'c1',email:'c1@example.invalid'},side:'customer',view:'booking-customer',bookings:[b],bookingPage:null});gd.bump();
 const customerRows=st.bookings;
 gd.setMock({rpc:async()=>({data:{unexpected:true}})});
 let invalidCustomer=false;try{await gd.openBookings(false);}catch{invalidCustomer=true;}
 check(invalidCustomer&&st.bookings===customerRows&&!st.busy,'invalid primary customer response preserves active bookings');
 gd.setMock({rpc:async(n,p)=>p.p_action==='list'&&p.p_payload.scope==='active'?{data:[b]}:p.p_action==='list'&&p.p_payload.scope==='history'?{data:{unexpected:true}}:{data:[]}});
 await gd.openBookings(false);
 check(st.bookings.length===1&&st.bookings[0].id===b.id&&st.bookingPartial&&!st.bookingPage&&!st.busy,'invalid optional history keeps active bookings with partial warning');
 st.customerBookingTab='history';gd.render();check(st.bookingHistoryUnavailable&&app.innerHTML.includes('Storico non disponibile')&&!app.innerHTML.includes('Nessuna prenotazione passata'),'unavailable history never appears empty');
 check(app.innerHTML.includes('gd-partial-recovery')&&app.innerHTML.includes('Aggiorna informazioni'),'partial data has direct recovery action');
 // Catalog transport success does not imply usable booking availability.
 gd.setMock({rpc:async(n,p)=>p.p_action==='catalog'?{data:[venue,null]}:n==='marketing_directory'?{data:[venue,null]}:p.p_action==='list'&&p.p_payload.scope==='active'?{data:[b]}:{data:[]}});
 await gd.openBookings(false,'v1');check(st.bookingCatalogUnavailable&&st.bookingCatalog.length===0&&st.bookingVenue===null&&st.bookingPartial&&st.discoveryDirectory.length===1,'invalid catalog blocks booking while valid public card survives');
 gd.setMock({rpc:async(n,p)=>p.p_action==='catalog'?{data:[venue]}:n==='marketing_directory'?{data:[venue]}:p.p_action==='list'&&p.p_payload.scope==='active'?{data:[b]}:{data:[]}});
 await gd.openBookings(false);check(!st.bookingCatalogUnavailable&&st.bookingCatalog.length===1&&!st.discoveryDirectoryUnavailable,'healthy catalog restores booking availability');
 // Drive the real customer modification submit handler; a successful write is not a failed save.
 gd.events();
 const futureSlot=new Date(Date.now()+3600000).toISOString(),futureDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(futureSlot));
 const editForm={id:'customer-booking-modify-form',dataset:{id:b.id},elements:{day:{value:futureDay},party:{value:'2'},slot:{value:futureSlot}}};
 for(const status of ['confirmed','pending']){
  st.customerBookingEdit={id:b.id,day:futureDay,party:2,slots:[{starts_at:futureSlot}]};
  st.bookingPartial=false;let writes=0,loads=0;
  gd.setMock({rpc:async(n,p)=>p.p_action==='customer_modify'?(writes++,{data:{status}}):(loads++,{error:{message:'OFFLINE'}})});
  await handlers.submit({preventDefault(){},target:editForm,submitter:{value:''}});
  check(writes===1&&loads===1&&st.customerBookingEdit===null&&st.customerBookingTab==='history'&&st.bookingPartial&&!st.busy,'successful '+status+' modification survives list refresh failure without resubmitting');
  check(toast.textContent.includes('Non ripetere la modifica')&&toast.textContent.includes(status==='pending'?'attendi conferma':'Prenotazione modificata'),'truthful '+status+' modification receipt');
 }
 st.customerBookingEdit={id:b.id,day:futureDay,party:2,slots:[{starts_at:futureSlot}]};
 gd.setMock({rpc:async()=>({error:{message:'BOOKING_SLOT_FULL'}})});
 await handlers.submit({preventDefault(){},target:editForm,submitter:{value:''}});
 check(st.customerBookingEdit.slots===null&&toast.textContent.includes('Orario senza coperti'),'server conflict clears stale modification slots');
 Object.assign(st,{bookingVenue:venue,bookingDraft:{day:futureDay,party:2,name:'Vecchio nome',voucher:''},bookingSlots:[{starts_at:futureSlot}],customerBookingTab:'discover'});
 const conflictForm={id:'booking-create-form',elements:{day:{value:futureDay},party:{value:'2'},name:{value:'Nome aggiornato'},voucher:{value:''},slot:{value:futureSlot}}};
 gd.setMock({rpc:async()=>({error:{message:'BOOKING_SLOT_FULL'}})});
 await handlers.submit({preventDefault(){},target:conflictForm,submitter:{value:''}});
 check(st.bookingSlots===null&&st.bookingDraft.name==='Nome aggiornato'&&st.bookingVenue===venue&&toast.textContent.includes('Orario senza coperti'),'create conflict keeps customer draft and clears obsolete slots');
 for(const response of [null,[],[{id:'w1',restaurant_id:venue.id,desired_day:futureDay,status:'waiting'}]]){Object.assign(st,{bookingVenue:venue,bookingDraft:{day:futureDay,party:2,name:'Nome aggiornato',voucher:''},bookingSlots:[],customerBookingTab:'discover'});gd.setMock({rpc:async()=>({data:response})});await handlers.submit({preventDefault(){},target:conflictForm,submitter:{value:'wait'}});check(st.bookingVenue===null&&st.customerBookingTab==='wait'&&toast.textContent.includes(response?.length?'Sei in lista':'Esito non verificato'),'waitlist join receipt verified before success');}
 st.bookingVenue=null;st.customerBookingTab='history';
 st.customerBookingEdit={id:b.id,day:futureDay,party:2,slots:null};
 gd.setMock({rpc:async()=>({data:{unexpected:true}})});
 await handlers.submit({preventDefault(){},target:editForm,submitter:{value:'slots'}});
 check(st.customerBookingEdit.slots===null&&!st.busy&&toast.textContent.includes('Impossibile verificare gli orari'),'malformed modification slots do not appear as sold out');
 const originalRows=st.bookings;let obsoleteWrites=0;gd.setMock({rpc:async()=>{obsoleteWrites++;return {data:[]}}});
 for(const row of [{...b,status:'cancelled'},{...b,arrived_at:b.starts_at},{...b,starts_at:new Date(Date.now()-60000).toISOString()}]){
  st.bookings=[row];st.customerBookingEdit={id:b.id,day:futureDay,party:2,slots:[{starts_at:futureSlot}]};
  await handlers.submit({preventDefault(){},target:editForm,submitter:{value:''}});
  check( obsoleteWrites===0&&toast.textContent.includes('non più modificabile'),'obsolete edit cannot write after booking state changes');
 }
 st.bookings=originalRows;st.customerBookingEdit=null;
 st.onlineWait=[{id:'w1',status:'waiting'}];gd.setMock({rpc:async()=>({data:null})});await handlers.click({preventDefault(){},target:{closest:()=>({dataset:{action:'online-wait-refresh'}})}});check(st.onlineWait?.[0]?.id==='w1'&&toast.textContent.includes('Lista d’attesa non verificata'),'invalid wait refresh retains prior list');


 Object.assign(st,{user:{id:'m1',email:'m1@example.invalid',email_confirmed_at:'2026-01-01'},profile:{id:'m1',nickname:'Gestore',customer_code:'GD-M'},side:'merchant',restaurants:[venue],merchantLicense:{is_usable:true},view:'booking-merchant',bookingAgendaPanel:'service',bookingAgendaDay:'',bookingAgendaStatus:'pending',bookingAgendaSearch:'Altro'});gd.bump();
 // Room date and table data must commit together, never show old tables under a new date.
 const roomDay='2027-01-03',nextRoomDay='2027-01-04',roomFixture={tables:[{id:'t1',label:'T1',zone:'Sala',active:true,seats:2,pos_x:1,pos_y:1}],bookings:[]},newRoom={tables:[{id:'t2',label:'T2',zone:'Sala',active:true,seats:4,pos_x:1,pos_y:1}],bookings:[]};
 Object.assign(st,{bookingSettings:{enabled:true,room_enabled:true},roomDay,roomData:roomFixture,roomBooking:'b1',roomEdit:'t1',roomMoveMode:true,bookingAgendaPanel:'room'});
 for(const data of [null,{}, {tables:[],bookings:[{id:'foreign',restaurant_id:'v2',starts_at:b.starts_at}]},{tables:[{id:'t1'},{id:'t1'}],bookings:[]}]){
  gd.setMock({rpc:async()=>({data})});let failed=false;try{await gd.openRoom(nextRoomDay)}catch{failed=true}
  check(failed&&st.roomDay===roomDay&&st.roomData===roomFixture&&st.roomBooking==='b1','malformed room response preserves day, table map and selection');
 }
 gd.setMock({rpc:async()=>({error:{message:'OFFLINE'}})});let roomFailed=false;try{await gd.openRoom(nextRoomDay)}catch{roomFailed=true}
 check(roomFailed&&st.roomDay===roomDay&&st.roomData===roomFixture,'room date change failure retains original date and map');
 let requestedDay;gd.setMock({rpc:async(n,p)=>{requestedDay=p.p_payload.day;return {data:newRoom}}});
 await gd.openRoom(nextRoomDay);
 check(requestedDay===nextRoomDay&&st.roomDay===nextRoomDay&&st.roomData===newRoom&&st.roomBooking===null&&st.roomEdit===null&&!st.roomMoveMode,'valid date change atomically replaces room and clears old selections');
 let resolveRoom;gd.setMock({rpc:()=>new Promise(r=>resolveRoom=r)});
 const oldRoom=gd.openRoom(roomDay);gd.bump();st.roomData=null;st.roomDay='';resolveRoom({data:roomFixture});await oldRoom;
 check(st.roomData===null&&st.roomDay==='','stale room response cannot overwrite new session');
 Object.assign(st,{roomDay,roomData:roomFixture,bookingAgendaPanel:'room',view:'booking-merchant'});const pendingRooms=[];gd.setMock({rpc:()=>new Promise(r=>pendingRooms.push(r))});
 const earlyRoom=gd.openRoom(nextRoomDay),latestRoom=gd.openRoom(roomDay);pendingRooms[0]({data:newRoom});await earlyRoom;check(st.roomDay===roomDay&&st.roomData===roomFixture,'older room response cannot win while newer date is loading');pendingRooms[1]({data:roomFixture});await latestRoom;check(st.roomDay===roomDay&&st.roomData===roomFixture,'latest room date commits atomically');
 const leavingRoom=gd.openRoom(nextRoomDay);st.bookingAgendaPanel='service';pendingRooms[2]({data:newRoom});await leavingRoom;check(st.bookingAgendaPanel==='service'&&st.roomData===roomFixture,'late room response cannot reopen room after navigation');
 st.bookingAgendaPanel='service';
 const tableData={tables:[{id:'a',active:true,seats:2},{id:'b',active:true,seats:4},{id:'inactive',active:false,seats:20}],bookings:[]},four={...b,party:4};
 check(!gd.roomAssignmentCapacity(tableData,four,['a']).sufficient,'insufficient selected capacity detected');
 check(gd.roomAssignmentCapacity(tableData,four,['a','b']).seats===6&&gd.roomAssignmentCapacity(tableData,four,['b']).sufficient,'combined and single-table capacity calculated');
 for(const [booking,ids] of [[four,[]],[four,['a','a']],[four,['inactive']],[four,['unknown']],[{...four,status:'completed'},['b']],[{...four,arrived_at:b.starts_at},['b']],[{...four,party:'invalid'},['b']]]){
  let denied=false;try{gd.roomAssignmentCapacity(tableData,booking,ids)}catch{denied=true}check(denied,'invalid room assignment rejected before server write');
 }
 Object.assign(st,{roomData:{...tableData,bookings:[four]},roomBooking:four.id,bookingAgendaPanel:'room',bookingSettings:{enabled:true,room_enabled:true}});
 let writes=0;gd.setMock({rpc:async()=>{writes++;return {data:{...tableData,bookings:[four]}}}});
 await handlers.submit({preventDefault(){},target:{id:'room-assign-form',querySelectorAll:()=>[{value:'a'}]}});
 check(writes===0&&toast.textContent.includes('abbastanza posti'),'real form rejects insufficient capacity before RPC');
 await handlers.submit({preventDefault(){},target:{id:'room-assign-form',querySelectorAll:()=>[{value:'b'}]}});
 check(writes===1&&toast.textContent.includes('Tavoli assegnati'),'valid room assignment submitted once');
 st.bookingAgendaPanel='service';
 let releaseFilter;gd.setMock({rpc:()=>new Promise(r=>releaseFilter=r)});
 const staleFilter=gd.changeAgendaSelection({bookingAgendaStatus:'confirmed'});
 st.user={id:'m2'};gd.bump();st.bookingAgendaStatus='all';releaseFilter({error:{message:'OFFLINE'}});await staleFilter;
 check(st.bookingAgendaStatus==='all','stale filter failure cannot restore old account selection');
 return passed;
}
module.exports=run;
if(require.main===module)run(fs.readFileSync(path.join(__dirname,'..','official.js'),'utf8')).then(rows=>{for(const row of rows)console.log('PASS '+row);console.log('PASS '+rows.length+' simulated booking resilience scenarios');}).catch(e=>{console.error(e);process.exitCode=1;});
