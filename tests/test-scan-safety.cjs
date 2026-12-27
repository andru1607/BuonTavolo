'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'..','official.js'),'utf8');
const start=src.indexOf('  function validateDinerPassToken('),end=src.indexOf('  async function claim(token)',start);
assert.ok(start>0&&end>start,'scanner helpers must be present');
const scope={};
vm.runInNewContext(src.slice(start,end)+';globalThis.GDScanTest={validateDinerPassToken,checkinError};',scope);
const {validateDinerPassToken,checkinError}=scope.GDScanTest;
const token='GD1:00000000-1111-4222-8333-444444444444';
assert.equal(validateDinerPassToken(' '+token+' '),token);
assert.equal(validateDinerPassToken(token.toLowerCase()),token);
assert.equal(validateDinerPassToken(' gd1:ABCDEFAB-1111-4222-8333-ABCDEFABCDEF '),'GD1:abcdefab-1111-4222-8333-abcdefabcdef');
for(const bad of ['', 'GD1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','GD1:00000000-1111-4222-8333-44444444444z','invalid','GD1:00000000-1111-4222-8333-444444444444\\nwrong']){
 assert.throws(()=>validateDinerPassToken(bad),/Codice non valido/);
}
assert.match(checkinError({message:'QR_SCADUTO_O_UTILIZZATO'}),/scaduto/);
assert.match(checkinError({message:'VISITA_GIA_REGISTRATA'}),/già stata registrata/);
assert.match(checkinError({message:'gd_no_self_checkin'}),/tuo DinerPass/);
assert.match(checkinError({message:'ACCESSO_BUSINESS_NON_ATTIVO'}),/Accesso del locale/);
assert.match(checkinError({message:'PROFILO_CLIENTE_NON_VALIDO'}),/Profilo cliente/);
assert.match(checkinError({message:'LOGIN_RICHIESTO'}),/Accesso non valido/);
assert.doesNotMatch(checkinError({message:'internal error: secret SQL connection details'}),/secret|SQL/);
assert.match(src,/rejectedScanToken=scannedValue;rejectedScanUntil=Date\.now\(\)\+4000/);
assert.match(src,/value===rejectedScanToken&&Date\.now\(\)<rejectedScanUntil/);
console.log('PASS: QR syntax, localized server errors, duplicate camera retry cooldown');


async function delayedCheckinRegression(source){
 const start=source.indexOf('  function validateDinerPassToken('),end=source.indexOf('  async function voidVisit',start);
 if(start<0||end<0)throw Error('QR controller anchors changed');
 const setup=new Function('source',`
 let accountLoadGeneration=1,venueScopeGeneration=1,reputationSharingEnabled=true,reputationTimer;
 const state={user:{id:'m1'},side:'merchant',merchantLicense:{is_usable:true}};
 let venue={id:'v1'},resolve,reject,refreshes=0,scans=0,notices=[],calls=[];
 const document={hidden:false},verifiedRestaurant=()=>venue,clearSharedReputation=()=>{},resetScanner=()=>{scans++},refresh=async()=>{refreshes++;accountLoadGeneration++},toast=x=>notices.push(x),render=()=>{},setTimeout=()=>0;
 const sb={rpc:(n,p)=>{calls.push(n);return new Promise((r,j)=>{resolve=r;reject=j})}};
 const invoke=eval('(function(){'+source+';return claim;})()');
 return {state,claim:invoke,notices,calls,changeVenue:()=>{venue={id:'v2'}},bumpScope:()=>venueScopeGeneration++,bump:()=>{accountLoadGeneration++},resolve:x=>resolve(x),reject:x=>reject(x),counts:()=>[refreshes,scans]};
 `);
 const code=source.slice(start,end),token='GD1:00000000-1111-4222-8333-444444444444';
 function check(ok,label){if(!ok)throw Error(label);}
 for(const transition of ['account','venue','generation','side','scope']){
  const t=setup(code),p=t.claim(token);
  if(transition==='account')t.state.user={id:'m2'};
  if(transition==='venue')t.changeVenue();
  if(transition==='generation')t.bump();
  if(transition==='side')t.state.side='customer';
  if(transition==='scope')t.bumpScope();
  t.resolve({data:[{guest_nickname:'PRIVATE',visit_id:'v'}]});await p;
  check(!t.notices.length&&t.counts().every(x=>x===0)&&t.calls.length===1,'stale '+transition+' leaked or modified UI');
 }
 const t=setup(code),p=t.claim(token);t.resolve({data:[{guest_nickname:'Cliente QA',visit_id:'visit'}]});
 await Promise.resolve();await Promise.resolve();await Promise.resolve();
 check(t.calls.includes('read_shared_dinerpass_reviews'),'valid check-in must request shared history when enabled');
 t.changeVenue();t.resolve({data:{available:true,reviews:[{rating:9}]}});await p;
 check(t.notices.length===1&&t.notices[0].includes('Cliente QA')&&!t.state.sharedReputation,'venue changed while loading shared history');
 for(const data of [null,[],[{visit_id:'v'},{visit_id:'w'}]]){const invalid=setup(code),pending=invalid.claim(token);invalid.resolve({data});await pending;check(invalid.calls.length===1&&invalid.notices[0].includes('non verificato')&&invalid.counts()[1]===1,'ambiguous check-in closes scanner and directs to register');}
 for(const kind of ['network','unknown-server','known-rejection']){const c=setup(code),p=c.claim(token);if(kind==='network')c.reject(Error('connection interrupted'));else c.resolve({error:{message:kind==='known-rejection'?'QR_SCADUTO_O_UTILIZZATO':'unexpected server fault'}});let rejected=false;try{await p}catch(e){rejected=/scaduto/.test(e.message);}check(kind==='known-rejection'?rejected&&c.counts()[1]===0:!rejected&&c.notices[0]?.includes('non verificato')&&c.counts()[1]===1,'check-in error classified safely: '+kind);}
 return 12;
}

delayedCheckinRegression(src).then(n=>console.log('PASS: '+n+' delayed QR response isolation scenarios')).catch(e=>{console.error(e);process.exitCode=1;});

async function cameraLifecycleRegression(source){
 const a=source.indexOf('  async function startCamera()'),b=source.indexOf('  function openScanner()',a);
 if(a<0||b<=a)throw Error('camera lifecycle anchors changed');
 const code=source.slice(a,b);
 const setup=Function('code',`
 let scannerOpen=true,lockedScan=false,cameraGeneration=1,scanStream=null,scanTimer=null,detector=null,rejectedScanToken='',rejectedScanUntil=0,resolve,stopped=0,claims=0;
 let playResolve,decodeResolve;
 const state={busy:false},video={play:()=>new Promise(r=>playResolve=r)},camera={innerHTML:'',querySelector:()=>video},other={innerHTML:'',querySelector:()=>video};
 let active=camera;
 const document={hidden:false,getElementById:id=>id==='camera'?active:null};
 const window={BarcodeDetector:class{detect(){return new Promise(r=>decodeResolve=r)}}};
 const navigator={mediaDevices:{getUserMedia:()=>new Promise(r=>resolve=r)}};
 const setTimeout=()=>1,clearTimeout=()=>{},toast=()=>{},claim=()=>claims++;
 const stream={getTracks:()=>[{stop(){stopped++}}]};
 const invoke=eval('(function(){'+code+';return startCamera;})()');
 return {invoke,detach:()=>active=other,close:()=>{scannerOpen=false;cameraGeneration++;},hide:()=>document.hidden=true,resolve:()=>resolve(stream),play:()=>playResolve(),decode:()=>decodeResolve([{rawValue:'GD1:00000000-1111-4222-8333-444444444444'}]),stopped:()=>stopped,claims:()=>claims,camera,other};
 `);
 for(const kind of ['detached','closed','hidden']){
  const t=setup(code),p=t.invoke();
  if(kind==='detached')t.detach();else if(kind==='closed')t.close();else t.hide();
  t.resolve();await p;
  if(t.stopped()!==1||t.claims()!==0||t.camera.innerHTML||t.other.innerHTML)throw Error('camera not safely released: '+kind);
 }
 for(const kind of ['play','decode']){
  const t=setup(code),p=t.invoke();t.resolve();await Promise.resolve();
  if(kind==='play'){t.detach();t.play();await p;}
  else {t.play();await p;t.detach();t.decode();await Promise.resolve();await Promise.resolve();}
  if(t.stopped()!==1||t.claims()!==0||t.other.innerHTML)throw Error('detached camera still used: '+kind);
 }
 if(!source.includes("window.addEventListener?.('pagehide',resetScanner)"))throw Error('pagehide scanner cleanup missing');
 return 6;
}

cameraLifecycleRegression(src).then(n=>console.log('PASS: '+n+' camera lifecycle scenarios')).catch(e=>{console.error(e);process.exitCode=1;});
