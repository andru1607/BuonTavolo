'use strict';
const fs=require('node:fs'),path=require('node:path');
async function run(source){
 const passed=[],check=(v,m)=>{if(!v)throw Error(m);passed.push(m)};
 const i=source.indexOf('  async function handlePushAction('),j=source.indexOf('  async function detachPushBeforeLogout(',i);
 if(i<0||j<=i)throw Error('Missing push controller');
 const setup=new Function('code','qa',`
 let accountLoadGeneration=1,resolveReg,resolveSub,resolveRPC,resolveAuth,resolvePermission;
 const state={user:{id:'u1',user_metadata:{gd_push_wanted:true}},side:'customer',pushStatus:{ready:true,subscribed:true,public_key:'fake'}};
 const calls=[],toasts=[],opts=[],renders=[],unsubs=[];
 const sub={endpoint:'fake',toJSON:()=>({endpoint:'fake'}),unsubscribe:async()=>{unsubs.push(true);}};
 const reg={pushManager:{getSubscription:()=>new Promise(r=>resolveSub=r),subscribe:async()=>sub}};
 const sb={auth:{updateUser:args=>{calls.push({action:'metadata',args});return new Promise(r=>resolveAuth=r);}}};
 const window={Notification:{requestPermission:()=>new Promise(r=>resolvePermission=r)},confirm:()=>true};
 const pushRegistration=()=>new Promise(r=>resolveReg=r);
 const pushDeviceRPC=(action,payload)=>{calls.push({action,payload});return new Promise(r=>resolveRPC=r);};
 const pushSupported=()=>true,iosPushNeedsInstall=()=>false,pushKey=()=>new Uint8Array(),pushTestToolsEnabled=()=>qa!==false;
 const setPushDeviceOptOut=(off,uid)=>opts.push({off,uid}),render=()=>renders.push(true),toast=x=>toasts.push(x),loadPushStatus=async()=>{};
 const invoke=eval('(function(){'+code+';return handlePushAction;})()');
 return {state,invoke,reg,sub,calls,toasts,opts,renders,unsubs,bump:()=>accountLoadGeneration++,resolveReg:x=>resolveReg(x),resolveSub:x=>resolveSub(x),resolveRPC:x=>resolveRPC(x),resolveAuth:x=>resolveAuth(x),resolvePermission:x=>resolvePermission(x)};
 `);
 let h=setup(source.slice(i,j)),p;
 for(const side of ['customer','merchant']){const publicCase=setup(source.slice(i,j),false);publicCase.state.side=side;await publicCase.invoke('push-test');check(!publicCase.calls.length&&!publicCase.toasts.length,'public '+side+' cannot request a diagnostic push from the app');}
 const start=source.indexOf('  function pushTestToolsEnabled('),end=source.indexOf('  async function handlePushAction(',start);
 if(start<0||end<=start)throw Error('Missing push settings panel');
 const panel=new Function('window','state','iosPushNeedsInstall','pushSupported','notice','button','e','date',source.slice(start,end)+';return pushSettingsPanel();');
 for(const side of ['customer','merchant'])for(const qa of [false,true]){
  const w={GOODDINER_PUBLIC_CONFIG:{supabaseUrl:qa?'https://mjyrzssdsxojbbahaome.supabase.co':'https://ixczkhmvbjszgmlqznlk.supabase.co'},location:{hostname:qa?'gooddiner-qa.vercel.app':'www.gooddiner.it'},Notification:{permission:'granted'}};
  const state={side,user:{id:'fixture'},pushStatus:{ready:true,subscribed:true,devices:1,last_test_at:'2026-12-27T00:00:00Z'}};
  const renderPanel=()=>panel(w,state,()=>false,()=>true,x=>x,(label,action)=>label+' '+action,x=>x,x=>x);
  const html=renderPanel();check(html.includes('push-off')&&html.includes('push-off-all'),'ordinary push controls remain for '+side);
  check(html.includes('push-test')===qa&&html.includes('Ultimo test')===qa,'diagnostics limited to QA for '+side);
  state.pushStatus.test_pending=true;check(renderPanel().includes('Test in coda')===qa,'pending test status limited to QA for '+side);
  if(!qa){w.location.hostname='gooddiner-qa.vercel.app';check(!renderPanel().includes('Test in coda'),'QA hostname alone does not enable diagnostics');}
 }
 for(const status of [{ready:false,subscribed:true},{ready:true,subscribed:false}]){
  h.state.pushStatus=status;let failed=false;try{await h.invoke('push-test')}catch{failed=true}
  check(failed&&!h.calls.length,'test requires current readiness and registration');
 }
 h=setup(source.slice(i,j));p=h.invoke('push-test');h.bump();h.resolveReg(h.reg);await p;check(!h.calls.length,'old registration lookup cannot send test');
 h=setup(source.slice(i,j));p=h.invoke('push-test');h.resolveReg(h.reg);await Promise.resolve();h.state.user={id:'u2'};h.resolveSub(h.sub);await p;check(!h.calls.length,'old subscription lookup cannot send test');
 h=setup(source.slice(i,j));p=h.invoke('push-test');h.resolveReg(h.reg);await Promise.resolve();h.resolveSub(h.sub);await Promise.resolve();h.bump();const replacement={ready:false};h.state.pushStatus=replacement;h.resolveRPC({ready:true,test_pending:true});await p;check(h.state.pushStatus===replacement&&!h.toasts.length&&!h.renders.length,'stale test response cannot overwrite state');
 h=setup(source.slice(i,j));p=h.invoke('push-test');h.resolveReg(h.reg);await Promise.resolve();h.resolveSub(h.sub);await Promise.resolve();h.resolveRPC({ready:true,subscribed:true,test_pending:true});await p;check(h.state.pushStatus.test_pending&&h.toasts.length===1&&h.renders.length===1,'test success displays pending, not delivered');
 for(const status of [{ready:false,subscribed:true},{ready:true,subscribed:false}]){
  h=setup(source.slice(i,j));p=h.invoke('push-test');h.resolveReg(h.reg);await Promise.resolve();h.state.pushStatus=status;h.resolveSub(h.sub);
  let failed=false;try{await p}catch{failed=true}
  check(failed&&!h.calls.length&&!h.toasts.length,'readiness rechecked immediately before test RPC');
 }
 h=setup(source.slice(i,j));p=h.invoke('push-on');h.bump();h.resolvePermission('granted');await p;check(!h.calls.length&&!h.opts.length,'permission result from old session ignored');
 h=setup(source.slice(i,j));p=h.invoke('push-on');h.resolvePermission('granted');await Promise.resolve();h.resolveReg(h.reg);await Promise.resolve();h.resolveSub(h.sub);await Promise.resolve();h.resolveRPC({ready:true,subscribed:true,devices:1});await p;
 check(h.state.pushStatus.subscribed===true&&h.opts.some(x=>x.off===false&&x.uid==='u1')&&h.renders.length===1&&h.toasts.length===1,'verified subscribe immediately renders active state');
 h=setup(source.slice(i,j));h.state.user.user_metadata.gd_push_wanted=false;p=h.invoke('push-on');h.resolvePermission('granted');await Promise.resolve();h.resolveReg(h.reg);await Promise.resolve();h.resolveSub(h.sub);await Promise.resolve();h.resolveRPC({ready:true,subscribed:true,devices:1});await Promise.resolve();h.resolveAuth({error:{message:'unavailable'}});let preferenceError=false;try{await p}catch{preferenceError=true}
 check(preferenceError&&h.state.pushStatus.subscribed===true&&h.renders.length===1&&!h.toasts.length,'verified registration rendered even when preference write fails, no false success');
 const grantedPanel={side:'customer',user:{id:'fixture'},pushStatus:{ready:true,subscribed:true,devices:1}};
 const wGranted={Notification:{permission:'granted'},location:{hostname:'www.gooddiner.it'}};
 const grantedHTML=panel(wGranted,grantedPanel,()=>false,()=>true,x=>x,(label,action)=>label+' '+action,x=>x,x=>x);
 check(grantedHTML.includes('Notifiche attive')&&!grantedHTML.includes('push-on')&&grantedHTML.includes('push-off'),'registered and permitted device has active status, not activation prompt');
 wGranted.Notification.permission='denied';const blockedHTML=panel(wGranted,grantedPanel,()=>false,()=>true,x=>x,(label,action)=>label+' '+action,x=>x,x=>x);
 check(!blockedHTML.includes('Notifiche attive')&&blockedHTML.includes('permesso del browser è negato'),'denied permission cannot be presented as active');
 h=setup(source.slice(i,j));p=h.invoke('push-off-all');h.state.user={id:'u2'};h.resolveAuth({data:{user:{id:'u1'}}});await p;check(h.calls.length===1&&h.state.user.id==='u2','old preference update cannot unsubscribe new account');
 h=setup(source.slice(i,j));p=h.invoke('push-off');h.resolveReg(h.reg);await Promise.resolve();h.resolveSub(h.sub);await Promise.resolve();h.bump();h.resolveRPC({});await p;check(!h.unsubs.length&&!h.renders.length,'old unsubscribe cannot detach new session browser subscription');
 for(const status of [null,{ready:true,subscribed:true,test_pending:false},{ready:true,subscribed:false,test_pending:true}]){
 h=setup(source.slice(i,j));p=h.invoke('push-test');h.resolveReg(h.reg);await Promise.resolve();h.resolveSub(h.sub);await Promise.resolve();h.resolveRPC(status);let failed=false;try{await p}catch{failed=true}
 check(failed&&h.state.pushStatus===null&&!h.toasts.length,'invalid push test receipt never claims test queued');
 }
 h=setup(source.slice(i,j));p=h.invoke('push-on');h.resolvePermission('granted');await Promise.resolve();h.resolveReg(h.reg);await Promise.resolve();h.resolveSub(h.sub);await Promise.resolve();h.resolveRPC({ready:true,subscribed:false});let badSubscribe=false;try{await p}catch{badSubscribe=true}check(badSubscribe&&h.state.pushStatus===null&&!h.toasts.length&&!h.opts.length,'invalid subscribe receipt does not report activation');
 h=setup(source.slice(i,j));p=h.invoke('push-off-all');h.resolveAuth({data:{user:{id:'u1',user_metadata:{gd_push_wanted:false}}}});await Promise.resolve();h.resolveRPC({ready:true,subscribed:true});let badUnsubscribe=false;try{await p}catch{badUnsubscribe=true}check(badUnsubscribe&&h.state.pushStatus===null&&!h.unsubs.length,'invalid unsubscribe receipt does not detach local device');
 h=setup(source.slice(i,j));p=h.invoke('push-off-all');h.resolveAuth({data:{user:{id:'u1',user_metadata:{gd_push_wanted:false}}}});await Promise.resolve();h.resolveRPC({ready:true,subscribed:false,devices:2});let partial=false;try{await p}catch{partial=true}check(partial&&h.state.pushStatus===null&&!h.unsubs.length,'all-device unsubscribe requires zero remaining devices');
 h=setup(source.slice(i,j));p=h.invoke('push-off');h.resolveReg(h.reg);await Promise.resolve();h.resolveSub(h.sub);await Promise.resolve();h.resolveRPC({ready:true,subscribed:true});let unverified=false;try{await p}catch{unverified=true}check(unverified&&h.state.pushStatus===null&&!h.unsubs.length,'single-device unsubscribe requires confirmed server receipt');
 h=setup(source.slice(i,j));p=h.invoke('push-off-all');h.resolveAuth({data:{user:{id:'foreign',user_metadata:{gd_push_wanted:false}}}});let wrong=false;try{await p}catch{wrong=true}check(wrong&&h.state.user.id==='u1'&&h.calls.length===1,'wrong auth receipt cannot replace current account or revoke subscriptions');
 h=setup(source.slice(i,j));p=h.invoke('push-off-all');h.resolveAuth({data:{user:{id:'u1',user_metadata:{gd_push_wanted:false}}}});await Promise.resolve();h.resolveRPC({ready:true,subscribed:false,devices:0});await Promise.resolve();h.resolveReg(h.reg);await Promise.resolve();h.resolveSub(h.sub);await p;check(h.unsubs.length===1&&h.state.pushStatus.devices===0,'verified zero devices permits local unsubscribe');
 check(!source.includes('<h2>Pagamenti</h2><p>GoodDiner Base')&&source.includes('<h2>Accesso gratuito</h2>'),'pilot conditions aligned with free access');
 return passed;
}
module.exports=run;
if(require.main===module)run(fs.readFileSync(path.join(__dirname,'..','official.js'),'utf8')).then(rows=>{for(const r of rows)console.log('PASS '+r);}).catch(e=>{console.error(e);process.exitCode=1;});
