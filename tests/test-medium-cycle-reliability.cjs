'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const src=fs.readFileSync('official.js','utf8'),swSrc=fs.readFileSync('sw.js','utf8'),installSrc=fs.readFileSync('install.js','utf8');
const slice=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(i>=0&&j>i);return s.slice(i,j);};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function qr(){
 const code=slice(src,'  function validateDinerPassToken(','  async function voidVisit(');
 const h=new Function(code+
 'let accountLoadGeneration=1,venueScopeGeneration=1;const reputationSharingEnabled=false;'+
 'const state={user:{id:"merchant-a"},side:"merchant",merchantLicense:{is_usable:true}},messages=[],calls=[];let resolve,finish;'+
 'const clearSharedReputation=()=>{},resetScanner=()=>{},verifiedRestaurant=()=>({id:"venue-a"}),toast=m=>messages.push(m);'+
 'const sb={rpc:(n,p)=>{calls.push(n);return new Promise(r=>resolve=r);}},refresh=()=>{accountLoadGeneration++;return new Promise(r=>finish=r);};'+
 'return {messages,calls,claim:()=>claim("GD1:00000000-1111-4222-8333-444444444444"),ack:data=>resolve(data),done:v=>finish(v),swap:()=>{accountLoadGeneration++;state.user={id:"merchant-b"};messages.length=0;}};');
 let a=h(),p=a.claim();assert.equal(a.messages.length,0);a.ack({data:{visit_id:'fixture',guest_nickname:'QA'}});await tick();assert.match(a.messages[0],/^Presenza registrata/);a.done(true);await p;assert.equal(a.messages.length,1);
 a=h();p=a.claim();a.ack({data:null});await tick();assert.equal(a.messages.length,0);a.done(true);await p;assert.match(a.messages[0],/non verificato/);
 a=h();p=a.claim();a.swap();a.ack({data:{visit_id:'fixture'}});await p;assert.equal(a.messages.length,0);
 a=h();p=a.claim();a.ack({data:{visit_id:'fixture'}});await tick();a.done(false);await p;assert.match(a.messages.at(-1),/Registro non aggiornato/);
 assert.match(src,/TROPPE_RICHIESTE_QR'\)\)throw Error\('Hai generato diversi codici QR/);
}
async function push(){
 const handlers={},notices=[],opened=[],navigated=[],focused=[];
 const c=(url)=>({url,navigate:x=>navigated.push(x),focus:()=>focused.push(url)});
 const root='https://www.gooddiner.it',inbox=root+'/?gd_notifications=1';
 let clients=[c(root+'/studio/'),c(root+'/?code=fixture'),c(root+'/')];
 const self={location:{origin:root},addEventListener:(n,f)=>handlers[n]=f,registration:{showNotification:(title,opts)=>{notices.push({title,opts});return Promise.resolve();}},clients:{matchAll:async()=>clients,openWindow:async url=>opened.push(url)}};
 new Function('self','caches','fetch','URL','Response',swSrc)(self,{},()=>{},URL,Response);
 async function event(name,data){let p;handlers[name]({...data,waitUntil:x=>p=x});await p;}
 await event('push',{data:{json:()=>({type:'test',name:'PRIVATE',rating:10})}});await event('push',{data:{json:()=>({type:'booking',name:'PRIVATE'})}});
 assert.equal(notices[0].opts.tag,'gooddiner-test');assert.equal(notices[1].opts.tag,'gooddiner-update');assert.ok(!JSON.stringify(notices).includes('PRIVATE'));
 await event('notificationclick',{notification:{close(){},data:{url:'https://evil.invalid'}}});assert.deepEqual(opened,[inbox]);assert.equal(navigated.length,0);
 clients.push(c(inbox));await event('notificationclick',{notification:{close(){}}});assert.deepEqual(focused,[inbox]);assert.equal(opened.length,1);
}
function reward(){
 const code=slice(src,'  function rewardWallet(){','  function merchantRewards(){');
 const render=new Function('progress','welcomeReleaseGate',code+'const rewardsEnabled=true,state={rewardProgress:progress,rewardOffers:[]},ownVouchers=()=>[],stats=()=>({positive:9}),notice=x=>x,button=()=>"";return rewardWallet();');
 assert.match(render(null),/Conteggio dei premi non verificato/);assert.doesNotMatch(render(null),/9 \/ 10/);assert.match(render(9),/9 \/ 10 recensioni positive/);assert.match(render(10),/0 \/ 10 recensioni positive/);assert.match(render(-1),/non verificato/);
 assert.match(render(9,true),/data-gd-legacy-progress hidden/);assert.match(render(9,true),/Buoni del programma storico/);assert.doesNotMatch(render(9,false),/data-gd-legacy-progress hidden/);
 assert.match(src,/state\.rewardProgress=!progress\?\.error&&Number\.isSafeInteger\(progress\?\.data\)&&progress\.data>=0\?progress\.data:null/);
}
async function updates(){
 const elements=new Map(),swEvents={};let reloads=0;
 function element(){return {children:[],listeners:{},setAttribute(){},addEventListener(n,f){this.listeners[n]=f;},append(...x){this.children.push(...x);},remove(){elements.delete(this.id);}};}
 const sw={controller:{id:'old'},addEventListener:(n,f)=>swEvents[n]=f,register:async()=>({update:async()=>{}})};
 const state={busy:true,view:'app'};
 const w={GD:{state},location:{hostname:'www.gooddiner.it',pathname:'/',search:'',hash:'',reload(){reloads++;}},addEventListener(){},matchMedia:()=>({matches:false})};
 const d={documentElement:{classList:{toggle(){}}},visibilityState:'visible',body:{append(n){elements.set(n.id,n);}},createElement:element,getElementById:id=>elements.get(id),addEventListener(){}};
 new Function('window','document','navigator',installSrc)(w,d,{serviceWorker:sw,onLine:true});
 sw.controller={id:'new'};swEvents.controllerchange();const bar=elements.get('gd-update-banner'),click=()=>bar.children[1].listeners.click();
 click();assert.equal(reloads,0);assert.match(bar.children[0].textContent,/Completa/);
 state.busy=false;state.view='review-compose';click();assert.equal(reloads,0);
 state.view='app';state.bookingDraft={party:2};click();assert.equal(reloads,0);
 state.bookingDraft=null;click();assert.equal(reloads,1);
}
(async()=>{await qr();await push();reward();await updates();console.log('PASS QR acknowledgement and rate limit, notification privacy/routing, verified reward progress, safe PWA reload');})().catch(e=>{console.error(e);process.exitCode=1;});
