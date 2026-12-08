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
 for(const location of [{search:'?gd_preview=merchant'},{hash:'#access_token=fixture'},{pathname:'/studio/'},{hostname:'preview.invalid'},{pathname:'/account.html'}])assert.equal(harness({location}).registered.length,0);
 assert.equal(harness({location:{pathname:'/scopri.html'}}).registered.length,1);
}
run().then(()=>console.log('PASS install lifecycle and device guidance')).catch(e=>{console.error(e);process.exitCode=1;});
