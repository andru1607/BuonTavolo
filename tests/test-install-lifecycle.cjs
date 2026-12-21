'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const src=fs.readFileSync(path.join(__dirname,'../install.js'),'utf8');
function harness(options={}){
 const winEvents={},docEvents={},alerts=[],registered=[],classes={};let change;
 const mql={matches:false,addEventListener:(name,fn)=>{change=fn}};
 if(options.legacy){delete mql.addEventListener;mql.addListener=fn=>{change=fn};}
 const window={location:{hostname:'www.gooddiner.it',pathname:'/',search:'',hash:'',...options.location},addEventListener:(n,f)=>winEvents[n]=f,matchMedia:()=>mql,alert:s=>alerts.push(s)};
 const document={documentElement:{classList:{toggle:(k,v)=>classes[k]=v}},addEventListener:(n,f)=>docEvents[n]=f};
 const navigator={userAgent:options.ua||'',platform:options.platform||'',maxTouchPoints:options.touch||0,standalone:options.standalone,serviceWorker:{register:async(...args)=>registered.push(args)}};
 new Function('window','document','navigator',src)(window,document,navigator);
 const click=()=>docEvents.click({target:{closest:()=>({})},preventDefault(){}});
 return {click,alerts,registered,classes,mql,change:()=>change(),winEvents};
}
async function run(){
 const ios=harness({ua:'iPhone Safari'});await ios.click();assert.match(ios.alerts[0],/Aggiungi alla schermata Home/);
 const ipad=harness({platform:'MacIntel',touch:5});await ipad.click();assert.match(ipad.alerts[0],/Aggiungi alla schermata Home/);
 const android=harness({ua:'Android Chrome'});await android.click();assert.match(android.alerts[0],/Installa app/);
 const mac=harness({ua:'Safari',platform:'MacIntel'});await mac.click();assert.match(mac.alerts[0],/Aggiungi al Dock/);
 const desktop=harness({ua:'Chrome'});await desktop.click();assert.match(desktop.alerts[0],/Chrome o Edge/);
 let prompts=0;const native=harness();native.winEvents.beforeinstallprompt({preventDefault(){},prompt:async()=>{prompts++},userChoice:Promise.resolve({outcome:'accepted'})});await native.click();assert.equal(prompts,1);assert.equal(native.alerts.length,0);native.winEvents.appinstalled();assert.equal(native.classes['gd-installed'],true);await native.click();assert.equal(prompts,1);
 const rejected=harness();rejected.winEvents.beforeinstallprompt({preventDefault(){},prompt:async()=>{throw Error('expired')}});await rejected.click();assert.equal(rejected.alerts.length,1);
 const installed=harness({standalone:true});await installed.click();assert.equal(installed.classes['gd-installed'],true);assert.equal(installed.alerts.length,0);
 const legacy=harness({legacy:true});legacy.mql.matches=true;legacy.change();assert.equal(legacy.classes['gd-installed'],true);
 assert.equal(ios.registered.length,1);
 assert.deepEqual(ios.registered[0],['/sw.js',{scope:'/',updateViaCache:'none'}]);
 for(const location of [{search:'?gd_preview=merchant'},{hash:'#access_token=fixture'},{pathname:'/studio/'},{hostname:'preview.invalid'},{pathname:'/account.html'}])assert.equal(harness({location}).registered.length,0);
 assert.equal(harness({location:{pathname:'/scopri.html'}}).registered.length,1);
}
async function updateLifecycle(){
 const swEvents={},docEvents={},winEvents={},elements=new Map();let updates=0,reloads=0,now=100000;
 const sw={controller:{id:'old'},addEventListener:(n,f)=>swEvents[n]=f,register:async()=>({update:async()=>{updates++}})};
 function element(){const node={children:[],listeners:{},setAttribute(){},addEventListener(n,f){this.listeners[n]=f;},append(...x){this.children.push(...x);},remove(){elements.delete(this.id);}};return node;}
 const body={append(node){elements.set(node.id,node);}};
 const d={documentElement:{classList:{toggle(){}}},visibilityState:'visible',body,createElement:element,getElementById:id=>elements.get(id),addEventListener:(n,f)=>docEvents[n]=f};
 const w={location:{hostname:'www.gooddiner.it',pathname:'/',search:'',hash:'',reload(){reloads++;}},addEventListener:(n,f)=>winEvents[n]=f,matchMedia:()=>({matches:false})};
 const n={serviceWorker:sw,onLine:true};
 new Function('window','document','navigator','Date',src)(w,d,n,{now:()=>now});await Promise.resolve();await Promise.resolve();
 assert.equal(updates,1);winEvents.pageshow();assert.equal(updates,1,'resume throttled');
 now+=61000;d.visibilityState='hidden';docEvents.visibilitychange();assert.equal(updates,1);
 d.visibilityState='visible';n.onLine=false;docEvents.visibilitychange();assert.equal(updates,1);
 n.onLine=true;winEvents.online();await Promise.resolve();await Promise.resolve();assert.equal(updates,2);
 sw.controller={id:'new'};swEvents.controllerchange();assert.equal(reloads,0,'no automatic loss of work');assert.equal(elements.size,1);
 swEvents.controllerchange();assert.equal(elements.size,1,'one banner');const bar=elements.get('gd-update-banner');assert.equal(bar.children[1].textContent,'Aggiorna');bar.children[1].listeners.click();assert.equal(reloads,1);bar.children[2].listeners.click();assert.equal(elements.size,0);
}
run().then(updateLifecycle).then(()=>console.log('PASS install lifecycle, device guidance and safe resume updates')).catch(e=>{console.error(e);process.exitCode=1;});
