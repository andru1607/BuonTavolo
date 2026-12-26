'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const sql=read('database/candidates/gooddiner_studio_push.sql'),worker=read('supabase/functions/gooddiner-studio-push/index.ts'),sw=read('studio/studio-push-sw.js'),app=read('studio/studio.js');
assert.match(sql,/enabled boolean not null default false/);
assert.match(sql,/references auth.sessions\(id\) on delete cascade/);
assert.match(sql,/not gd_studio_private.studio_push_session_valid\(uid,sid\)/);
assert.match(sql,/for update skip locked/);
assert.match(sql,/jsonb_array_elements_text\(d.leased_keys\)/);
assert.match(sql,/revoke all on function public.gooddiner_studio_push_claim\(text\),public.gooddiner_studio_push_ack\(text,uuid,uuid,text\) from public,anon,authenticated,service_role/);
assert.match(sql,/grant execute on function public.gooddiner_studio_push_claim\(text\),public.gooddiner_studio_push_ack\(text,uuid,uuid,text\) to service_role/);
assert.match(worker,/GOODDINER_STUDIO_PUSH_PROJECT_REF/);
assert.match(worker,/JSON.stringify\(\{type:j.test\?"studio-test":"studio-activity"\}\)/);
assert.doesNotMatch(sw,/caches\.|addEventListener\('fetch'/);
assert.match(sw,/showNotification\('GoodDiner Studio'/);
assert.match(sw,/gd_studio_notices=1/);
assert.match(app,/Notification.requestPermission\(\)/);
assert.match(app,/studioPushInfo\?\.ready/);
assert.match(app,/studioPushAfterLogout\(sessionEpoch\)/);
assert.match(read('studio/vercel.json'),/worker-src 'self'/);
console.log('PASS isolated Studio push candidate: fail closed, session binding, worker-only claims, generic notification content');

// Execute the actual endpoint predicate after stripping its TypeScript annotation.
const allowedLine=worker.split('\n').find(x=>x.startsWith('const allowed='));
const allow=require('node:vm').runInNewContext(allowedLine.replace('(s:string)','(s)')+';allowed',{URL});
for(const endpoint of ['https://web.push.apple.com/path','https://abc-123.push.apple.com/path','https://fcm.googleapis.com/fcm/send/fixture','https://updates.push.services.mozilla.com/wpush/v2/fixture'])assert.equal(allow(endpoint),true,endpoint);
for(const endpoint of ['https://web.push.apple.com.evil.example/path','http://web.push.apple.com/path','https://web.push.apple.com:444/path','https://user@web.push.apple.com/path','https://web.push.apple.com/path#bad','https://localhost/path'])assert.equal(allow(endpoint),false,endpoint);
console.log('PASS actual push endpoint allowlist, including Apple and Google');

// Revocation must remain available during an outage and report partial results honestly.
const disableStart=app.indexOf('async function studioDisablePush()'),disableEnd=app.indexOf('async function studioTestPush()',disableStart);
assert.ok(disableStart>=0&&disableEnd>disableStart);
const disabledPanel=app.slice(app.indexOf("if(studioPushInfo?.ready!==true){"),app.indexOf("if(Notification.permission==='denied')"));
assert.match(disabledPanel,/Disattiva dispositivo/);
(async()=>{
 for(const mode of ['both','server_down','local_down','session_changed']){
  const messages=[];let localCalls=0;let ctx;
  const sub={endpoint:'https://web.push.apple.com/fixture',unsubscribe:async()=>{localCalls++;return mode!=='local_down'}};
  ctx={sessionEpoch:1,token:'fixture',studioClaims:()=>({sub:'qa-operator'}),studioPushInfo:{ready:false,subscribed:true},studioPushSubscription:async()=>sub,studioPushAPI:async()=>{if(mode==='session_changed')ctx.sessionEpoch=2;if(mode==='server_down')throw Error('offline');return {subscribed:false,ready:false}},render:()=>{},message:m=>messages.push(m)};
  await require('node:vm').runInNewContext(app.slice(disableStart,disableEnd)+';studioDisablePush()',ctx);
  if(mode==='session_changed'){assert.equal(localCalls,0);assert.equal(messages.length,0);continue;}
  assert.equal(localCalls,1);
  if(mode==='both')assert.equal(messages[0],'Notifiche push disattivate su questo dispositivo.');
  if(mode==='server_down')assert.match(messages[0],/rimozione dal server non è ancora confermata/);
  if(mode==='local_down')assert.match(messages[0],/non confermata/);
 }
 console.log('PASS push revocation during outage and session change');
})().catch(e=>{console.error(e);process.exitCode=1});

// Execute the actual service worker with isolated notification and window fixtures.
(async()=>{
 const handlers={},notices=[],opened=[],navigated=[];let focused=0,closed=0,wait;
 const self={location:{origin:'https://studio.example.invalid'},addEventListener:(n,f)=>handlers[n]=f,registration:{showNotification:async(title,options)=>notices.push({title,options})},clients:{matchAll:async()=>[{url:'https://other.invalid/',navigate:()=>{throw Error('foreign client')},focus(){}},{url:'https://studio.example.invalid/',navigate:async url=>navigated.push(url),focus:async()=>focused++}],openWindow:async url=>opened.push(url)}};
 require('node:vm').runInNewContext(sw,{self,URL});
 const push=async payload=>{wait=null;handlers.push({data:{json:()=>payload},waitUntil:p=>{wait=p}});await wait};
 await push({type:'unknown'});assert.equal(notices.length,0);
 await push({type:'studio-activity',name:'PRIVATE_FIXTURE',email:'qa@example.invalid',route:'https://other.invalid/'});
 assert.equal(notices.length,1);assert.doesNotMatch(JSON.stringify(notices[0]),/PRIVATE_FIXTURE|qa@example.invalid|other.invalid/);
 await push({type:'studio-test'});assert.match(notices[1].options.body,/prova/);
 handlers.notificationclick({notification:{close:()=>closed++,data:{route:'https://other.invalid/'}},waitUntil:p=>{wait=p}});await wait;
 assert.equal(closed,1);assert.equal(focused,1);assert.deepEqual(navigated,['https://studio.example.invalid/?gd_studio_notices=1']);assert.equal(opened.length,0);
 self.clients.matchAll=async()=>[];handlers.notificationclick({notification:{close(){}},waitUntil:p=>{wait=p}});await wait;assert.deepEqual(opened,['https://studio.example.invalid/?gd_studio_notices=1']);
 console.log('PASS actual Studio service worker: generic payload and fixed same-origin click route');
})().catch(e=>{console.error(e);process.exitCode=1});
