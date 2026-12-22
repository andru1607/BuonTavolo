'use strict';
const fs=require('node:fs'),path=require('node:path');
async function run(source){
 const passed=[],check=(v,m)=>{if(!v)throw Error(m);passed.push(m)};
 const i=source.indexOf('  async function handlePushAction('),j=source.indexOf('  async function detachPushBeforeLogout(',i);
 if(i<0||j<=i)throw Error('Missing push controller');
 const setup=new Function('code',`
 let accountLoadGeneration=1,resolveReg,resolveSub,resolveRPC,resolveAuth,resolvePermission;
 const state={user:{id:'u1',user_metadata:{gd_push_wanted:true}},side:'customer',pushStatus:{ready:true,subscribed:true,public_key:'fake'}};
 const calls=[],toasts=[],opts=[],renders=[],unsubs=[];
 const sub={endpoint:'fake',toJSON:()=>({endpoint:'fake'}),unsubscribe:async()=>{unsubs.push(true);}};
 const reg={pushManager:{getSubscription:()=>new Promise(r=>resolveSub=r),subscribe:async()=>sub}};
 const sb={auth:{updateUser:args=>{calls.push({action:'metadata',args});return new Promise(r=>resolveAuth=r);}}};
 const window={Notification:{permission:'granted',requestPermission:()=>new Promise(r=>resolvePermission=r)},confirm:()=>true};
 const pushRegistration=()=>new Promise(r=>resolveReg=r);
 const pushDeviceRPC=(action,payload)=>{calls.push({action,payload});return new Promise(r=>resolveRPC=r);};
 const pushSupported=()=>true,iosPushNeedsInstall=()=>false,pushKey=()=>new Uint8Array();
 const setPushDeviceOptOut=(off,uid)=>opts.push({off,uid}),render=()=>renders.push(true),toast=x=>toasts.push(x),loadPushStatus=async()=>{};
 const invoke=eval('(function(){'+code+';return handlePushAction;})()');
 return {state,invoke,reg,sub,calls,toasts,opts,renders,unsubs,setPermission:p=>window.Notification.permission=p,bump:()=>accountLoadGeneration++,resolveReg:x=>resolveReg(x),resolveSub:x=>resolveSub(x),resolveRPC:x=>resolveRPC(x),resolveAuth:x=>resolveAuth(x),resolvePermission:x=>resolvePermission(x)};
 `);
 let h=setup(source.slice(i,j)),p;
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
 for(const permission of ['default','denied']){
  h=setup(source.slice(i,j));h.setPermission(permission);let refused=false;try{await h.invoke('push-test')}catch(e){refused=e.message.includes('permesso')}
  check(refused&&!h.calls.length,'test requires granted device permission: '+permission);
 }
 h=setup(source.slice(i,j));p=h.invoke('push-test');h.resolveReg(h.reg);await Promise.resolve();h.setPermission('default');h.resolveSub(h.sub);let lostPermission=false;try{await p}catch(e){lostPermission=e.message.includes('permesso')}
 check(lostPermission&&!h.calls.length&&!h.toasts.length,'permission revoked during lookup prevents test');
 h=setup(source.slice(i,j));p=h.invoke('push-on');h.resolvePermission('granted');await Promise.resolve();h.resolveReg(h.reg);await Promise.resolve();h.resolveSub(h.sub);await Promise.resolve();h.resolveRPC({ready:false,subscribed:true});await p;
 check(h.toasts.length===1&&h.toasts[0].includes('non è al momento operativo'),'registered but unavailable service does not claim activation');
 check(!source.includes('<h2>Pagamenti</h2><p>GoodDiner Base')&&source.includes('<h2>Accesso gratuito</h2>'),'pilot conditions aligned with free access');
 return passed;
}
module.exports=run;
if(require.main===module)run(fs.readFileSync(path.join(__dirname,'..','official.js'),'utf8')).then(rows=>{for(const r of rows)console.log('PASS '+r);}).catch(e=>{console.error(e);process.exitCode=1;});
