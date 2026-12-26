'use strict';
const BASE='https://ixczkhmvbjszgmlqznlk.supabase.co',KEY='sb_publishable_e0YLlfwOSM1ReX9pjZZuJQ_4TCfqDPm';
const $=id=>document.getElementById(id), el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
const SESSION_KEY='gd-studio-session-v1';
// Enable only after enrollment/recovery and coordinated backend cutover have been tested.
const STUDIO_MFA_REQUIRED=false;
let sessionEpoch=0,mfaAttempt=null;
let token=null,refreshToken=null,expiresAt=0,remember=false,refreshing=null,data=null,tab='home',tool='restaurants',busy=false,decision=null,issued=null,billingLab=null,financeData=null,financeDays=30;let emailDrafts=null;let editionRows=null,editionEdit=null,editionJPEG=null,editionLoad=0;
let studioPushInfo=null,studioPushChecking=false,studioInviteInfo=null,studioLeadContact=null,studioInviteLoading=false;
let studioNoticeSnapshot=null,studioNoticeRead=new Set(),studioNoticeTimer=null,studioNoticeLoading=false,studioNoticeUpdated=0,studioNoticeStale=false,studioNoticeFocus=null;
const labels={notifications:'Notifiche',home:'Panoramica',requests:'Richieste ristoratori',invites:'Inviti ristoratori',tools:'Strumenti'};
const statuses={pending:'In attesa',approved:'Approvata',rejected:'Rifiutata',active:'Attivo',used:'Utilizzato',expired:'Scaduto / revocato',trialing:'In prova',suspended:'Sospeso',received:'Ricevuta',in_review:'In esame',resolved:'Risolta',accepted:'Accolta'};
const dt=v=>v?new Date(v).toLocaleString('it-IT',{dateStyle:'short',timeStyle:'short'}):'—';
function message(t){$('message').textContent=t;$('message').hidden=!t}
async function api(path,body,auth=true){const epoch=sessionEpoch;const uid=studioClaims(token)?.sub;if(auth)await ensureSession();if(auth&&(epoch!==sessionEpoch||(uid&&uid!==studioClaims(token)?.sub)))throw Error('Sessione cambiata.');if(auth&&STUDIO_MFA_REQUIRED&&!path.startsWith('/auth/v1/')&&studioClaims(token)?.aal!=='aal2')throw Error('MFA_OPERATORE_RICHIESTA');const headers={'apikey':KEY,'Content-Type':'application/json'};if(auth&&token)headers.Authorization='Bearer '+token;const r=await fetch(BASE+path,{method:'POST',headers,body:JSON.stringify(body),cache:'no-store'});const j=await r.json();if(auth&&(epoch!==sessionEpoch||(uid&&uid!==studioClaims(token)?.sub)))throw Error('Sessione cambiata.');if(!r.ok){const e=new Error(j.message||j.msg||j.error_description||'Operazione non riuscita');e.status=r.status;e.code=j.code||j.error_code;throw e;}return j}
const rpc=(a,p={})=>api('/rest/v1/rpc/gooddiner_studio',{p_action:a,p_payload:p});
function error(e){const m=e.message||'';return m.includes('MFA_OPERATORE_RICHIESTA')?'Verifica a due fattori richiesta.':m.includes('STUDIO_ACCESS_DENIED')?'Questo account non è autorizzato a Studio.':m.includes('Invalid login')?'Email o password non valide.':m.includes('JWT')?'Sessione scaduta: esci e accedi di nuovo.':m.includes('ACCOUNT_RISTORATORE_NON_VERIFICATO')?'Il ristoratore deve confermare l’email.':'Operazione non riuscita: '+m}
async function task(fn){if(busy)return;busy=true;const controls=[...document.querySelectorAll('button')];controls.forEach(x=>x.disabled=true);message('');try{await fn()}catch(e){if(STUDIO_MFA_REQUIRED&&['MFA_OPERATORE_RICHIESTA','Sessione aggiornata. Riprova la verifica.'].includes(e.message)&&token){try{await prepareStudioMfa()}catch{message('Verifica di sicurezza non disponibile. Accedi nuovamente.')}}else message(error(e))}finally{busy=false;controls.forEach(x=>x.disabled=false)}}
function reset(){editionLoad++;editionRows=null;editionEdit=null;editionJPEG=null;forgetSession();stopStudioNotices();emailDrafts=null;data=null;billingLab=null;financeData=null;financeDays=30;issued=null;decision=null;if($('modal').open)$('modal').close();$('note').value='';$('password').value='';$('workspace').hidden=true;$('nav').hidden=true;$('logout').hidden=true;$('login').hidden=false;$('view').replaceChildren();message('')}
function readStored(){try{return JSON.parse(localStorage.getItem(SESSION_KEY)||'null')}catch{return null}}
function forgetSession(){sessionEpoch++;clearStudioMfa();token=null;refreshToken=null;expiresAt=0;remember=false;try{localStorage.removeItem(SESSION_KEY)}catch{}}
function acceptSession(auth){if(!auth.access_token||!auth.refresh_token)throw Error('Sessione non valida.');token=auth.access_token;refreshToken=auth.refresh_token;expiresAt=Number(auth.expires_at||Math.floor(Date.now()/1000)+Number(auth.expires_in||3600))*1000;if(remember){try{localStorage.setItem(SESSION_KEY,JSON.stringify({refreshToken,token,expiresAt}))}catch{}}}
function denied(e){return [400,401,403].includes(e.status)||/STUDIO_ACCESS_DENIED|refresh.token.*(invalid|not found|already used)/i.test(e.message||'')}
async function ensureSession(){if(token&&Date.now()<expiresAt-60000)return;if(refreshing)return refreshing;refreshing=(async()=>{const renew=async()=>{const saved=remember?readStored():null;if(saved?.refreshToken&&saved.refreshToken!==refreshToken){refreshToken=saved.refreshToken;token=saved.token;expiresAt=saved.expiresAt;if(token&&Date.now()<expiresAt-60000)return}if(!refreshToken)throw Error('Sessione scaduta.');try{acceptSession(await api('/auth/v1/token?grant_type=refresh_token',{refresh_token:refreshToken},false))}catch(e){if(denied(e))reset();throw e}};if(navigator.locks?.request&&remember)await navigator.locks.request(SESSION_KEY,renew);else await renew()})();try{await refreshing}finally{refreshing=null}}

function studioClaims(jwt){
 try{const part=String(jwt||'').split('.')[1];if(!part)return null;
 const x=JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'=')));
 return typeof x.sub==='string'?x:null;
 }catch{return null}
}
// Client-side claim is a UX check only; backend verifies the signed JWT and operator role.
function clearStudioMfa(){mfaAttempt=null;const panel=$('studioMfa');if(panel){panel.replaceChildren();panel.hidden=true;}}
function hideStudioForMfa(){
 data=null;financeData=null;billingLab=null;emailDrafts=null;editionRows=null;editionEdit=null;editionJPEG=null;editionLoad++;issued=null;decision=null;
 if($('modal').open)$('modal').close();$('note').value='';$('view').replaceChildren();$('workspace').hidden=true;$('nav').hidden=true;$('login').hidden=true;$('launch').hidden=true;$('logout').hidden=false;
}
async function studioAuthUser(access){
 const r=await fetch(BASE+'/auth/v1/user',{method:'GET',headers:{apikey:KEY,Authorization:'Bearer '+access},cache:'no-store'});
 if(!r.ok)throw Error('Verifica sessione non disponibile.');
 return r.json();
}
function studioMfaCurrent(attempt){return mfaAttempt===attempt&&sessionEpoch===attempt.epoch&&token===attempt.access&&studioClaims(token)?.sub===attempt.uid;}
function showStudioMfa(text,factors=[]){
 const p=$('studioMfa');p.replaceChildren();p.hidden=false;p.append(el('h1','Verifica di sicurezza'),el('p',text));
 if(!factors.length){p.append(el('p','Configura il secondo fattore nell’account GoodDiner prima di accedere a Studio. Non condividere la chiave o i codici con nessuno.'),button('Riprova',()=>task(openWorkspace),'primary'));return;}
 const form=el('form');const label=el('label','Autenticatore');const select=el('select');select.setAttribute('aria-label','Autenticatore');
 factors.forEach((f,i)=>{const opt=el('option',f.friendly_name||'Autenticatore '+(i+1));opt.value=f.id;select.append(opt)});label.append(select);
 const codeLabel=el('label','Codice di sei cifre');const input=el('input');input.type='text';input.inputMode='numeric';input.autocomplete='one-time-code';input.pattern='[0-9]{6}';input.maxLength=6;input.required=true;codeLabel.append(input);
 const submit=el('button','Verifica e accedi','primary');submit.type='submit';form.append(label,codeLabel,submit);p.append(form);
 form.onsubmit=e=>{e.preventDefault();if(busy)return;const value=input.value.trim();input.value='';task(()=>verifyStudioMfa(select.value,value));};
}
async function prepareStudioMfa(){
 clearStudioMfa();hideStudioForMfa();await ensureSession();
 const claims=studioClaims(token);if(!claims)throw Error('Sessione non valida.');
 const attempt=mfaAttempt={epoch:sessionEpoch,access:token,uid:claims.sub,factors:[]};
 const u=await studioAuthUser(attempt.access);if(!studioMfaCurrent(attempt))return false;
 if(u.id!==attempt.uid||!u.email_confirmed_at||u.is_anonymous)throw Error('Sessione non valida.');
 attempt.factors=(Array.isArray(u.factors)?u.factors:[]).filter(f=>f.factor_type==='totp'&&f.status==='verified'&&typeof f.id==='string');
 showStudioMfa(attempt.factors.length?'Inserisci il codice del tuo autenticatore.':'Non risulta un autenticatore TOTP verificato.',attempt.factors);return false;
}
async function requireStudioMfa(){
 await ensureSession();if(studioClaims(token)?.aal==='aal2'){clearStudioMfa();return true;}
 return prepareStudioMfa();
}
async function verifyStudioMfa(factorId,code){
 const f=mfaAttempt;if(!f||!studioMfaCurrent(f)||!f.factors.some(x=>x.id===factorId))throw Error('Verifica non disponibile.');
 if(!/^[0-9]{6}$/.test(code))throw Error('Inserisci il codice di sei cifre.');
 await ensureSession();if(!studioMfaCurrent(f))throw Error('Sessione aggiornata. Riprova la verifica.');
 const url='/auth/v1/factors/'+encodeURIComponent(factorId);
 // Auth endpoints are not administrative RPCs; they authenticate the current bearer.
 const challenge=await api(url+'/challenge',{});if(!studioMfaCurrent(f))return;
 if(!challenge.id)throw Error('Verifica non disponibile.');
 const result=await api(url+'/verify',{challenge_id:challenge.id,code});if(!studioMfaCurrent(f))return;
 const claims=studioClaims(result.access_token);
 if(claims?.aal!=='aal2'||claims.sub!==f.uid||!result.refresh_token)throw Error('Sessione MFA non valida.');
 acceptSession(result);clearStudioMfa();await openWorkspace();
}

async function openWorkspace(){if(STUDIO_MFA_REQUIRED&&!await requireStudioMfa())return;data=await loadDashboard();try{await loadFinance()}catch{financeData=null}tab=new URLSearchParams(location.search).get('gd_studio_notices')==='1'?'notifications':'home';render();$('login').hidden=true;$('workspace').hidden=false;$('nav').hidden=false;$('logout').hidden=false;$('launch').hidden=true;startStudioNotices();if(tab==='notifications')void loadStudioPush()}
function launchFailure(){ $('launchError').textContent='Connessione non disponibile. Riprova senza effettuare un nuovo accesso.';$('launchError').hidden=false;$('launchRetry').hidden=false;$('launchExit').hidden=false}
async function bootStudio(){const saved=readStored();if(!saved?.refreshToken){reset();$('launch').hidden=true;return}remember=true;refreshToken=saved.refreshToken;token=saved.token;expiresAt=Number(saved.expiresAt)||0;$('launch').hidden=false;$('launchError').hidden=true;$('launchRetry').hidden=true;$('launchExit').hidden=true;try{await ensureSession();await openWorkspace()}catch(e){if(denied(e)||!refreshToken){reset();$('launch').hidden=true;message('Accedi nuovamente per continuare.')}else launchFailure()}}
$('launchRetry').onclick=()=>{if(!busy)task(bootStudio)};
$('launchExit').onclick=()=>{reset();$('launch').hidden=true};
$('loginform').addEventListener('submit',e=>{e.preventDefault();task(async()=>{try{forgetSession();remember=$('remember').checked;const auth=await api('/auth/v1/token?grant_type=password',{email:$('email').value.trim(),password:$('password').value},false);acceptSession(auth);$('password').value='';await openWorkspace()}catch(e){reset();throw e}})});
$('logout').onclick=()=>{if(busy)return;const old=token;reset();void studioPushAfterLogout(sessionEpoch);if(old)fetch(BASE+'/auth/v1/logout',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+old},cache:'no-store'}).catch(()=>{})};
window.addEventListener('storage',e=>{if(e.key===SESSION_KEY&&!e.newValue&&remember){reset();$('launch').hidden=true}});
async function loadDashboard(){const d=await rpc('dashboard');try{d.bookingStats=await api('/rest/v1/rpc/gooddiner_booking_schedule',{p_action:'studio_stats',p_payload:{}})}catch{d.bookingStats=null}return d}
async function refresh(){data=await loadDashboard();syncStudioNotices(data);if(tab==='tools'&&tool==='editions')await loadEditions();try{await loadFinance()}catch{financeData=null}render()}

/* Studio notices use only the operator-authorized dashboard RPC. No consumer
   push registration, no browser token export, and no alerts outside Studio. */
function studioNoticeRows(snapshot){
 const rows=[];
 const groups=[['lead',snapshot?.leads,['new'],'Nuova richiesta di invito','requests'],['application',snapshot?.applications,['pending'],'Domanda di attivazione','requests'],['privacy',snapshot?.privacy,['received','in_review'],'Richiesta privacy','tools'],['dispute',snapshot?.disputes,['pending'],'Contestazione da gestire','tools']];
 for(const [kind,items,states,title,target] of groups){
  if(!Array.isArray(items))continue;
  for(const x of items){if(typeof x?.id!=='string'||!x.id||!states.includes(x.status))continue;rows.push({key:kind+':'+x.id,id:x.id,kind,title,target,detail:kind==='lead'||kind==='application'?[x.restaurant_name,x.city].filter(v=>typeof v==='string'&&v).join(' · '):'Apri Studio per i dettagli',created:x.created_at||''});}
 }
 const rank={lead:0,application:1,privacy:2,dispute:3};
 return [...new Map(rows.map(x=>[x.key,x])).values()].sort((a,b)=>rank[a.kind]-rank[b.kind]||(Date.parse(b.created)||0)-(Date.parse(a.created)||0));
}
function syncStudioNotices(snapshot){
 studioNoticeSnapshot=snapshot;studioNoticeUpdated=Date.now();studioNoticeStale=false;
 updateStudioBell();
}
function updateStudioBell(){
 const rows=studioNoticeRows(studioNoticeSnapshot);
 const count=rows.filter(x=>!studioNoticeRead.has(x.key)).length;
 const badge=$('studioUnread');badge.textContent=count>99?'99+':String(count);badge.hidden=count===0;
 $('studioBell').setAttribute('aria-label','Notifiche, '+count+' non lette');$('studioBell').setAttribute('aria-pressed',String(tab==='notifications'));
}
function stopStudioNotices(){
 if(studioNoticeTimer!==null)clearInterval(studioNoticeTimer);studioNoticeTimer=null;studioNoticeLoading=false;studioNoticeSnapshot=null;studioNoticeRead.clear();studioPushInfo=null;studioPushChecking=false;studioInviteInfo=null;studioLeadContact=null;studioInviteLoading=false;studioNoticeUpdated=0;studioNoticeStale=false;studioNoticeFocus=null;
 updateStudioBell();
}
function startStudioNotices(){
 if(studioNoticeTimer!==null)clearInterval(studioNoticeTimer);
 syncStudioNotices(data);studioNoticeTimer=setInterval(()=>void pollStudioNotices(),30000);
}
async function pollStudioNotices(){
 if(!token||!data||busy||studioNoticeLoading||document.visibilityState!=='visible'||$('workspace').hidden||$('modal').open)return;
 const epoch=sessionEpoch,uid=studioClaims(token)?.sub;
 if(!uid)return;
 studioNoticeLoading=true;
 try{
  const fresh=await rpc('dashboard');
  if(epoch!==sessionEpoch||uid!==studioClaims(token)?.sub||!data)return;
  syncStudioNotices(fresh);
  if(tab==='notifications'&&!busy&&!$('view').contains(document.activeElement))render();
 }catch{
  if(epoch===sessionEpoch&&uid===studioClaims(token)?.sub&&data){studioNoticeStale=true;if(tab==='notifications'&&!busy&&!$('view').contains(document.activeElement))render();}
 }finally{if(epoch===sessionEpoch)studioNoticeLoading=false}
}
function openStudioNotice(row){
 return task(async()=>{
  const epoch=sessionEpoch,uid=studioClaims(token)?.sub;
  const fresh=await loadDashboard();
  if(epoch!==sessionEpoch||uid!==studioClaims(token)?.sub||!data)return;
  data=fresh;syncStudioNotices(fresh);studioNoticeRead.add(row.key);
  tab=row.target;tool=row.kind==='privacy'?'privacy':row.kind==='dispute'?'disputes':tool;
  studioNoticeFocus=row.id;if(tab==='requests')await loadStudioInvites(false);render();
  const target=[...$('view').querySelectorAll('[data-notice-id]')].find(x=>x.dataset.noticeId===row.id);
  if(target){target.scrollIntoView({block:'center'});target.focus({preventScroll:true});}
  else message('La richiesta non è più presente nell’elenco recente.');
 });
}

/* Studio push is independent of the consumer PWA. The server remains the
   source of readiness, operator authorization and device preference state. */
const studioPushEvents={lead:'Richieste di invito',application:'Domande di attivazione',privacy:'Richieste privacy',dispute:'Contestazioni',customer:'Nuovi clienti',invite_used:'Inviti utilizzati'};
const studioPushAPI=(action,subscription={})=>api('/rest/v1/rpc/gooddiner_studio_push',{p_action:action,p_subscription:subscription});
function studioPushSupported(){return window.isSecureContext===true&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window}
function studioPushOwn(reg){return !!reg&&[reg.active,reg.waiting,reg.installing].filter(Boolean).some(w=>new URL(w.scriptURL,location.origin).origin===location.origin&&new URL(w.scriptURL,location.origin).pathname==='/studio-push-sw.js')}
async function studioPushRegistration(){if(!studioPushSupported())return null;const reg=await navigator.serviceWorker.getRegistration('/');return studioPushOwn(reg)?reg:null}
async function studioPushSubscription(){const reg=await studioPushRegistration();return reg?reg.pushManager.getSubscription():null}
function studioPushKey(s){if(typeof s!=='string'||!/^B[A-Za-z0-9_-]{86}$/.test(s))throw Error('Chiave push non disponibile.');const raw=atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'='));return Uint8Array.from(raw,c=>c.charCodeAt(0))}
async function loadStudioPush(){
 if(!data||!token||studioPushChecking)return;
 if(!studioPushSupported()){studioPushInfo={unsupported:true};if(tab==='notifications')render();return;}
 const epoch=sessionEpoch,uid=studioClaims(token)?.sub;studioPushChecking=true;
 try{const sub=await studioPushSubscription();const result=await studioPushAPI('status',sub?{endpoint:sub.endpoint}:{});if(epoch===sessionEpoch&&uid===studioClaims(token)?.sub&&data){studioPushInfo=result;if(tab==='notifications'&&!busy)render()}}
 catch{if(epoch===sessionEpoch&&uid===studioClaims(token)?.sub&&data){studioPushInfo={ready:false};if(tab==='notifications'&&!busy)render()}}
 finally{if(epoch===sessionEpoch)studioPushChecking=false}
}
async function studioEnablePush(events){
 if(!studioPushInfo?.ready||!studioPushSupported()||!events.length)throw Error('Notifiche push non disponibili.');
 const epoch=sessionEpoch,uid=studioClaims(token)?.sub;
 // This is invoked directly from the opt-in button, before any async lookup.
 const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
 if(permission!=='granted')throw Error('Permesso notifiche non concesso.');
 if(epoch!==sessionEpoch||uid!==studioClaims(token)?.sub)throw Error('Sessione cambiata.');
 let reg=await navigator.serviceWorker.getRegistration('/');
 if(reg&&!studioPushOwn(reg))throw Error('Un altro servizio web è già registrato. Nessuna modifica effettuata.');
 if(!reg)reg=await navigator.serviceWorker.register('/studio-push-sw.js',{scope:'/'});
 reg=await navigator.serviceWorker.ready;
 if(!studioPushOwn(reg)||epoch!==sessionEpoch||uid!==studioClaims(token)?.sub)throw Error('Servizio push non valido o sessione cambiata.');
 let sub=await reg.pushManager.getSubscription();let created=false;
 if(!sub){sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:studioPushKey(studioPushInfo.public_key)});created=true}
 try{const json=sub.toJSON();studioPushInfo=await studioPushAPI('subscribe',{endpoint:json.endpoint,keys:json.keys,events});if(!studioPushInfo?.subscribed)throw Error('Registrazione non confermata dal server.');render();message('Dispositivo registrato. La consegna può essere verificata con una notifica di prova.')}
 catch(e){if(created&&epoch===sessionEpoch&&uid===studioClaims(token)?.sub)try{await sub.unsubscribe()}catch{}throw e}
}
async function studioDisablePush(){
 const epoch=sessionEpoch,uid=studioClaims(token)?.sub;
 const current=()=>epoch===sessionEpoch&&uid===studioClaims(token)?.sub;
 const sub=await studioPushSubscription();if(!current())return;
 if(!sub){studioPushInfo=null;render();message('Nessuna sottoscrizione push presente su questo dispositivo.');return;}
 let result=null,serverConfirmed=false,localConfirmed=false;
 try{result=await studioPushAPI('unsubscribe',{endpoint:sub.endpoint});serverConfirmed=result?.subscribed===false}catch{}
 if(!current())return;
 try{localConfirmed=await sub.unsubscribe()===true||!(await studioPushSubscription())}catch{}
 if(!current())return;
 studioPushInfo=serverConfirmed&&localConfirmed?result:{ready:false,subscribed:!localConfirmed};render();
 if(serverConfirmed&&localConfirmed)message('Notifiche push disattivate su questo dispositivo.');
 else if(localConfirmed)message('Notifiche disattivate sul dispositivo. La rimozione dal server non è ancora confermata.');
 else message('Disattivazione del dispositivo non confermata. Riprova o disabilita le notifiche nelle impostazioni del telefono.');
}
async function studioTestPush(){
 const sub=await studioPushSubscription();if(!sub)throw Error('Dispositivo non registrato.');
 studioPushInfo=await studioPushAPI('test',{endpoint:sub.endpoint});render();message('Prova messa in coda. La ricezione sul telefono non è ancora confermata.');
}
async function studioPushAfterLogout(epoch){
 try{const sub=await studioPushSubscription();if(sub&&epoch===sessionEpoch&&!token)await sub.unsubscribe()}catch{}
}
function studioPushPanel(){
 const p=el('section',undefined,'studio-push-settings');p.append(el('h3','Notifiche sul telefono'));
 if(!studioPushSupported()){p.append(info('Per le notifiche su iPhone aggiungi Studio alla schermata Home e aprilo da lì. È necessario un browser compatibile.'));return p;}
 if(studioPushInfo?.ready!==true){p.append(info('Consegna push non ancora attiva o servizio non disponibile. Il centro notifiche interno resta utilizzabile.'),button('Verifica disponibilità push',()=>void loadStudioPush()),button('Disattiva dispositivo',()=>task(studioDisablePush)));return p;}
 if(Notification.permission==='denied'){p.append(info('Notifiche bloccate dal dispositivo. Controlla le impostazioni del browser o di iPhone.'));if(studioPushInfo.subscribed)p.append(button('Disattiva dispositivo',()=>task(studioDisablePush)));return p;}
 const form=el('fieldset');form.append(el('legend','Quali aggiornamenti vuoi ricevere?'));
 const selected=new Set(studioPushInfo.events||['lead','application']);
 for(const [key,label] of Object.entries(studioPushEvents)){const l=el('label',undefined,'check'),input=el('input');input.type='checkbox';input.value=key;input.checked=selected.has(key);l.append(input,document.createTextNode(label));form.append(l)}
 p.append(form,button(studioPushInfo.subscribed?'Salva preferenze':'Attiva notifiche push',()=>task(async()=>{const events=[...form.querySelectorAll('input:checked')].map(x=>x.value);if(!events.length)throw Error('Seleziona almeno un tipo di notifica.');await studioEnablePush(events)}),'primary'));
 if(studioPushInfo.subscribed){
  p.append(button('Invia notifica di prova',()=>task(studioTestPush)),button('Disattiva dispositivo',()=>task(studioDisablePush)));
  if(studioPushInfo.test_pending)p.append(info('Prova in attesa di consegna.'));
  if(studioPushInfo.last_sent_at)p.append(info('Ultimo invio accettato dal servizio push: '+dt(studioPushInfo.last_sent_at)));
 }
 p.append(info('A schermo bloccato non vengono mostrati nomi, email o informazioni personali.'));
 return p;
}


const studioInviteAPI=(action,payload={})=>api('/rest/v1/rpc/gooddiner_studio_business_invite',{p_action:action,p_payload:payload});
async function loadStudioInvites(draw=true){
 if(!data||!token||studioInviteLoading)return;
 const epoch=sessionEpoch,uid=studioClaims(token)?.sub;studioInviteLoading=true;
 try{const result=await studioInviteAPI('status');if(epoch===sessionEpoch&&uid===studioClaims(token)?.sub&&data)studioInviteInfo=result}
 catch{if(epoch===sessionEpoch&&uid===studioClaims(token)?.sub&&data)studioInviteInfo={ready:false,requests:[]}}
 finally{if(epoch===sessionEpoch){studioInviteLoading=false;if(draw&&tab==='requests'&&!busy)render()}}
}
function studioInviteItem(x){
 const a=item(x.restaurant_name,x.status==='new'?'Nuova':x.status,x.city+' · '+dt(x.created_at));a.dataset.noticeId=x.id;a.tabIndex=-1;
 const states=(studioInviteInfo?.requests||[]).filter(r=>r.lead_id===x.id);
 const invite=states.find(r=>r.kind==='invite'),received=states.find(r=>r.kind==='received');
 const labels={pending:'In coda',leased:'In elaborazione',accepted:'Accettata dal server email',failed:'Invio fallito',uncertain:'Esito da verificare',expired:'Scaduta'};
 if(received)a.append(info('Conferma richiesta: '+(labels[received.state]||received.state)));
 if(invite)a.append(info('Email di invito: '+(labels[invite.state]||invite.state)));
 if(studioLeadContact?.id===x.id)a.append(info('Contatto dichiarato: '+studioLeadContact.email));
 if(studioInviteInfo?.ready===true){
  a.append(button('Mostra email del contatto',()=>task(async()=>{const r=await studioInviteAPI('contact',{id:x.id});studioLeadContact={id:x.id,email:String(r.email||'')};render()})));
  if(x.status==='new'&&!invite)a.append(button('Verifica e approva invito',()=>modal('business_invite_approve',x,true,'Approva richiesta di invito',true),'primary'));
 }
 return a;
}

function studioNoticesPanel(){
 const p=panel('Da gestire');p.append(info('Aggiornamento automatico ogni 30 secondi con Studio aperto. Le notifiche non lette valgono per questa sessione.'));
 if(studioNoticeUpdated)p.append(info('Ultimo controllo: '+dt(studioNoticeUpdated)));
 if(studioNoticeStale)p.append(info('Aggiornamento non riuscito. I dati mostrati potrebbero non essere attuali.'));
 const rows=studioNoticeRows(studioNoticeSnapshot);
 p.append(button('Segna tutte come lette',()=>{for(const r of rows)studioNoticeRead.add(r.key);render()}));
 list(p,rows,r=>{const a=item(r.title,studioNoticeRead.has(r.key)?'Letta':'Nuova',r.detail+' · '+dt(r.created));a.append(button('Apri richiesta',()=>openStudioNotice(r),'primary'));return a});
 p.append(studioPushPanel());
 return p;
}
$('studioBell').onclick=()=>{if(busy||!data)return;tab='notifications';issued=null;message('');render();void pollStudioNotices();void loadStudioPush()};
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void pollStudioNotices()});

$('refresh').onclick=()=>task(refresh);
$('nav').onclick=e=>{const b=e.target.closest('[data-tab]');if(!b||busy)return;tab=b.dataset.tab;issued=null;studioLeadContact=null;message('');render();if(tab==='requests')void loadStudioInvites()};
function button(text,fn,cls){const b=el('button',text,cls);b.type='button';b.onclick=fn;return b}
function panel(title){const p=el('section',undefined,'panel');p.append(el('h2',title));return p}
function info(text){return el('p',text,'muted')}
function item(name,status,desc){const a=el('article',undefined,'item'),h=el('div',undefined,'itemhead');h.append(el('strong',name),el('span',statuses[status]||status||'—','status'));a.append(h,info(desc));return a}
function actions(a,...bs){const r=el('div',undefined,'actions');r.append(...bs);a.append(r)}
function list(p,arr,renderItem){if(!arr.length)p.append(info('Nessun elemento disponibile.'));else arr.forEach(x=>p.append(renderItem(x)))}
function modal(action,x,accept,title,proof=false){decision={action,id:x.id,accept};$('modalTitle').textContent=title;$('modalInfo').textContent='La decisione sarà registrata. Non inserire documenti, segreti o dati personali nella motivazione.';$('note').value='';$('proof').checked=false;$('proof').required=proof;$('proofwrap').hidden=!proof;const isLicense=action==='license_set';$('statuswrap').hidden=!isLicense;$('datewrap').hidden=!isLicense;$('until').value='';$('modal').showModal()}
$('cancel').onclick=()=>$('modal').close();
$('decisionform').onsubmit=e=>{e.preventDefault();if(!decision)return;const d=decision,p={id:d.id,decision:d.accept,note:$('note').value.trim()};if(d.action==='license_set'){p.status=$('licenseStatus').value;p.until=$('until').value?new Date($('until').value+'T23:59:59').toISOString():null}task(async()=>{if(d.action==='business_invite_approve'){const queued=await studioInviteAPI('approve',{id:d.id,verified:$('proof').checked,note:p.note});if(queued?.queued!==true)throw Error('Invito non confermato dal server.');}else await rpc(d.action,p);$('modal').close();decision=null;$('note').value='';if(d.action==='business_invite_approve')await loadStudioInvites(false);await refresh();message(d.action==='business_invite_approve'?'Invito approvato e messo in coda. La consegna email deve ancora essere confermata.':'Operazione registrata.')})};
function search(p,arr,fn){const input=el('input');input.placeholder='Cerca nome, città o stato';input.setAttribute('aria-label','Cerca');const holder=el('div');const draw=()=>{holder.replaceChildren();const q=input.value.toLowerCase().trim();list(holder,arr.filter(x=>JSON.stringify(x).toLowerCase().includes(q)),fn)};input.oninput=draw;p.append(input,holder);draw()}
async function billingCall(action,id,options={}){const result=await api('/functions/v1/gooddiner-billing-test',{action,...(id?{id}:{}),...options});if(result.error)throw Error(result.error);return result}
function openStripeTest(url,host){const u=new URL(url);if(u.protocol!=='https:'||u.hostname!==host)throw Error('Destinazione Stripe non valida.');location.assign(u.href)}
const financeEuro=cents=>new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR'}).format(Number(cents||0)/100);
const financeStatus={active:'Attivo',trialing:'In prova',past_due:'In ritardo',unpaid:'Non pagato',incomplete:'Incompleto',incomplete_expired:'Scaduto',canceled:'Annullato',not_started:'Checkout da completare',checkout_expired:'Checkout scaduto',paid:'Pagata',open:'Aperta',uncollectible:'Insoluta',void:'Annullata',draft:'Bozza',paused:'Sospeso'};
async function loadFinance(){financeData=await api('/rest/v1/rpc/gooddiner_billing_finance',{p_days:financeDays});}
function financeCSV(){if(!financeData)return;const f=financeData;const cell=v=>{let x=String(v??'');if(/^[\s]*[=+@-]/.test(x)||/^[\t\r\n]/.test(x))x="'"+x;return '"'+x.replace(/"/g,'""')+'"'};const rows=[['GoodDiner Sandbox - importi simulati, non fiscali'],['Periodo (giorni)',f.days],['Report generato',f.generated_at],['Storico: ultime 100 fatture del periodo'],['Locale','Fattura','Stato','Emessa','Pagata','Dovuto EUR','Pagato EUR','Residuo EUR','Motivo'],...(f.history||[]).map(r=>[r.label,r.invoice_id,r.status,r.issued_at,r.paid_at,(Number(r.amount_due)/100).toFixed(2).replace('.',','),(Number(r.amount_paid)/100).toFixed(2).replace('.',','),(Number(r.amount_remaining)/100).toFixed(2).replace('.',','),r.billing_reason]),[],['Abbonamenti - ultimi 100'],['Locale','Piano','Stato','Pagamento','Scadenza','Fine prova','Disdetta programmata'],...(f.subscriptions||[]).map(r=>[r.label,r.plan_code||'monthly',r.subscription_status,r.payment_status,r.period_end,r.trial_end,r.cancel_at_period_end?'Sì':'No'])];const blob=new Blob(['\uFEFF'+rows.map(row=>row.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='gooddiner-sandbox-'+f.days+'giorni.csv';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}
function financePanel(){const p=panel('Economia · Sandbox');p.append(info('Dati degli abbonamenti creati tramite GoodDiner. Il checkout dimostrativo esterno è escluso. Importi simulati: nessun incasso reale.'));const sel=el('select');sel.setAttribute('aria-label','Periodo fatture');for(const n of [7,30,90,365]){const o=el('option','Ultimi '+n+' giorni');o.value=n;sel.append(o)}sel.value=String(financeDays);sel.onchange=()=>task(async()=>{financeDays=Number(sel.value);await loadFinance();render()});p.append(sel,button('Aggiorna dati economici',()=>task(async()=>{await loadFinance();render()}),'primary'));if(!financeData){p.append(info('Carica il report economico per consultare i dati.'));return p}const f=financeData,t=f.stats||{},inv=f.invoices||{},g=el('div',undefined,'grid');for(const [label,value] of [['Ricavi mensili nominali',financeEuro(t.mrr_nominal_cents)],['Fatture pagate nel periodo',financeEuro(inv.paid_cents)],['Abbonamenti attivi',t.active],['In prova gratuita',t.trialing],['Rinnovi entro 30 giorni',t.renewals_30d],['Pagamenti problematici',t.past_due],['Importo aperto / insoluto',financeEuro(inv.open_cents)],['Disdette programmate',t.cancel_scheduled],['Annullati',t.cancelled]]){const c=el('div',undefined,'metric');c.append(el('span',label),el('strong',String(value??'—')));g.append(c)}p.append(g,info('Ricavi mensili nominali: listino mensile o annuale diviso 12, per abbonamenti attivi, pagati e non scaduti. Esclude prove gratuite e non sottrae promozioni. Non è una previsione garantita. Le fatture pagate sono lorde, prima di rimborsi e commissioni. Gli importi aperti e gli stati si riferiscono a tutti i test integrati.'));p.append(info('Ultima sincronizzazione: '+dt(t.last_sync)+' · Report: '+dt(f.generated_at)),button('Esporta CSV (elenchi visualizzati)',financeCSV));const subs=panel('Abbonamenti · ultimi 100');list(subs,f.subscriptions||[],r=>{const a=item(r.label,financeStatus[r.subscription_status]||r.subscription_status,(r.plan_code==='annual'?'Annuale':'Mensile')+' · Pagamento: '+(r.payment_status==='paid'?'Pagato':'Non pagato')+' · Fine periodo: '+dt(r.period_end)+(r.trial_end?' · Fine prova: '+dt(r.trial_end):''));if(r.cancel_at_period_end)a.append(info('Disdetta a fine periodo'));return a});p.append(subs);const hist=panel('Fatture · periodo selezionato');list(hist,f.history||[],r=>item(r.label+' · '+financeEuro(r.amount_due),financeStatus[r.status]||r.status,'Emessa '+dt(r.issued_at)+' · Pagato '+financeEuro(r.amount_paid)+' · Residuo '+financeEuro(r.amount_remaining)));p.append(hist);return p}
function billingPanel(){const p=panel('Stripe · Laboratorio abbonamenti');p.append(info('Solo Sandbox. 29,90 € al mese o 299 € all’anno simulati; nessun incasso reale e nessuna modifica alle licenze commerciali.'));p.append(button('Verifica collegamento',()=>task(async()=>{billingLab=await billingCall('status');render()}),'primary'));if(!billingLab)return p;p.append(info(billingLab.configured?'Segreti di test presenti. Esegui un nuovo checkout per verificare l’integrazione.':'Configurazione server incompleta: chiave Stripe di test e firma webhook richieste.'));if(billingLab.configured){const plan=el('select');plan.setAttribute('aria-label','Piano Sandbox');for(const [v,l] of [['monthly','Mensile · 29,90 €'],['annual','Annuale · 299 €']]){const o=el('option',l);o.value=v;plan.append(o)}const trial=el('select');trial.setAttribute('aria-label','Prova gratuita');for(const [v,l] of [['0','Pagamento immediato · GDTEST10 facoltativo'],['14','14 giorni gratuiti, poi rinnovo']]){const o=el('option',l);o.value=v;trial.append(o)}p.append(plan,trial,info('Prova gratuita una volta. Promozione non cumulabile con la prova.'),button('Avvia checkout Sandbox',()=>task(async()=>{const r=await billingCall('checkout',null,{plan:plan.value,trial_days:Number(trial.value)});openStripeTest(r.url,'checkout.stripe.com')}),'primary'));}const runs=billingLab.runs||[];if(!runs.length)p.append(info('Nessuna prova avviata da questo laboratorio. I pagamenti creati precedentemente con un link esterno non compaiono qui.'));for(const r of runs){const a=item('Prova del '+dt(r.created_at),r.subscription_status,(r.plan_code==='annual'?'Annuale':'Mensile')+' · Pagamento: '+r.payment_status+' · Fine periodo: '+dt(r.period_end)+(r.trial_end?' · Fine prova: '+dt(r.trial_end):''));if(billingLab.configured){const bs=[button('Sincronizza',()=>task(async()=>{const x=await billingCall('sync',r.id);billingLab.runs=x.runs;try{await loadFinance()}catch{financeData=null}render()}))];if(r.subscription_id)bs.push(button('Gestisci abbonamento',()=>task(async()=>{const x=await billingCall('portal',r.id);openStripeTest(x.url,'billing.stripe.com')})));actions(a,...bs)}p.append(a)}return p}

const editionRPC=(action,payload={})=>api('/rest/v1/rpc/gooddiner_studio_editions',{p_action:action,p_payload:payload});
async function loadEditions(){const seq=++editionLoad;const rows=await editionRPC('list');if(seq===editionLoad&&token)editionRows=rows;}
const editionThemes={original:['#E5D6EF','#421C39'],explorer:['#C8DFD5','#234B40'],connoisseur:['#F3D0BD','#713E2D'],icon:['#421C39','#F0D6E2'],legend:['#222225','#E6CB91']};
function editionImageURL(jpeg){return typeof jpeg==='string'&&jpeg.length<=200000&&/^[A-Za-z0-9+/]+={0,2}$/.test(jpeg)?'data:image/jpeg;base64,'+jpeg:null;}
async function encodeEditionImage(file){if(!file||file.size>12000000||!/^image\/(jpeg|png|webp)$/.test(file.type))throw Error('Scegli JPG, PNG o WebP fino a 12 MB.');const url=URL.createObjectURL(file);try{const image=new Image();image.src=url;await image.decode();if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>40000000)throw Error('Dimensioni immagine non supportate.');const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=606;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,1000,606);const scale=Math.max(1000/image.naturalWidth,606/image.naturalHeight),w=image.naturalWidth*scale,h=image.naturalHeight*scale;ctx.drawImage(image,(1000-w)/2,(606-h)/2,w,h);for(const q of [.86,.74,.6,.45,.3,.18]){const jpg=canvas.toDataURL('image/jpeg',q).split(',')[1];if(jpg.length<=200000&&editionImageURL(jpg))return jpg;}throw Error('Immagine troppo complessa. Scegli un file più semplice.');}finally{URL.revokeObjectURL(url)}}
function editionField(form,label,input){const l=el('label',label);l.append(input);form.append(l);return input;}
function editionsPanel(){const p=panel('DinerPass · Editor edizioni');p.append(info('Carica grafiche personali, crea traguardi gratuiti o prepara edizioni a pagamento. Nessun pagamento reale è abilitato. Le regole delle edizioni pubblicate restano immutabili.'));p.append(button('Aggiorna catalogo',()=>task(async()=>{await loadEditions();render()})));if(!editionRows){p.append(info('Apri il catalogo per iniziare.'),button('Carica catalogo',()=>task(async()=>{await loadEditions();render()}),'primary'));return p;}p.append(button('Nuova edizione',()=>{editionEdit={code:'',name:'',theme:'original',kind:'achievement',threshold:10,price_cents:199,enabled:false};editionJPEG=null;render()},'primary'));
if(editionEdit){const x=editionEdit,form=el('form',undefined,'edition-form'),preview=el('div',undefined,'edition-preview'),pic=el('img'),label=el('strong',x.name||'Nuova edizione'),brand=el('span','GOODDINER · DINERPASS');pic.alt='';pic.hidden=true;preview.append(pic,brand,label,el('small','NOME CLIENTE · CODICE PERSONALE'));form.append(preview);
const code=editionField(form,'Codice univoco',el('input'));code.value=x.code;code.required=true;code.pattern='[a-z0-9-]{1,40}';code.maxLength=40;code.readOnly=editionRows.some(y=>y.code===x.code);code.placeholder='es. estate-2027';
const title=editionField(form,'Nome edizione',el('input'));title.value=x.name;title.required=true;title.maxLength=60;
const kind=editionField(form,'Tipo',el('select'));for(const [v,l] of [['achievement','Traguardo gratuito'],['paid','Edizione a pagamento (bozza)']]){const o=el('option',l);o.value=v;kind.append(o)}kind.value=x.kind;kind.disabled=x.enabled;
const threshold=editionField(form,'Ristoranti differenti',el('input'));threshold.type='number';threshold.min=x.enabled?'0':'1';threshold.max='10000';threshold.step='1';threshold.value=x.threshold;threshold.disabled=x.enabled;
const price=editionField(form,'Prezzo in euro',el('input'));price.type='number';price.min='.99';price.max='99.99';price.step='.01';price.value=((x.price_cents||199)/100).toFixed(2);
const theme=editionField(form,'Palette base',el('select'));for(const v of Object.keys(editionThemes)){const o=el('option',v);o.value=v;theme.append(o)}theme.value=x.theme;
const file=editionField(form,'Grafica personale (JPG, PNG, WebP)',el('input'));file.type='file';file.accept='image/jpeg,image/png,image/webp';form.append(info('Formato ideale 1000 × 606 px, ritaglio centrale automatico. La grafica viene compressa e il QR resta separato. Carica solo opere che hai diritto di usare.'));
const update=()=>{const colors=editionThemes[theme.value]||editionThemes.original;preview.style.backgroundColor=colors[0];preview.style.color=colors[1];label.textContent=title.value||'Nuova edizione';threshold.parentNode.hidden=kind.value==='paid';price.parentNode.hidden=kind.value!=='paid';publishBtn.hidden=x.enabled||kind.value==='paid';const src=editionImageURL(editionJPEG);pic.hidden=!src;if(src)pic.src=src;};
const save=publish=>task(async()=>{if(!form.reportValidity())return;const payload={code:code.value.trim(),name:title.value.trim(),theme:theme.value,kind:kind.value,threshold:kind.value==='paid'?0:Number(threshold.value),price_cents:kind.value==='paid'?Math.round(Number(price.value)*100):null,publish:x.enabled||publish,...(editionJPEG?{jpeg:editionJPEG}:{})};if(publish&&!x.enabled&&!confirm('Pubblicare questa edizione gratuita? Il traguardo non potrà più essere cambiato.'))return;await editionRPC('save',payload);editionEdit=null;editionJPEG=null;await loadEditions();render();message('Edizione salvata.');});
const publishBtn=button('Pubblica traguardo',()=>save(true),'primary');form.append(button(x.enabled?'Salva modifiche':'Salva bozza',()=>save(false),'primary'),publishBtn,button('Annulla',()=>{editionEdit=null;editionJPEG=null;render()}));form.onsubmit=e=>e.preventDefault();title.oninput=update;theme.onchange=update;kind.onchange=update;file.onchange=()=>task(async()=>{if(file.files?.[0]){editionJPEG=await encodeEditionImage(file.files[0]);update()}});update();if(x.artwork_revision&&!editionJPEG){const target=x;editionRPC('artwork',{code:x.code}).then(r=>{if(editionEdit===target&&preview.isConnected&&!editionJPEG){const src=editionImageURL(r?.jpeg);if(src){pic.src=src;pic.hidden=false}}}).catch(()=>{})}p.append(form);}
for(const x of editionRows){const a=item(x.name,x.enabled?'Pubblicata':'Bozza',x.kind==='paid'?financeEuro(x.price_cents)+' · vendita non attiva':x.threshold+' ristoranti · '+x.unlocks+' sblocchi');a.append(button('Modifica',()=>{editionEdit={...x};editionJPEG=null;render()}));p.append(a);}return p;}

function emailCampaignRPC(a,p={}){return api('/rest/v1/rpc/gooddiner_email_campaigns',{p_action:a,p_payload:p})}
function emailCampaignPanel(){const p=panel('Comunicazioni GoodDiner');p.append(info('Mittente: GoodDiner <aggiornamenti@gooddiner.com>. Provider: Brevo. Nessun contatto viene esportato.'));const health=info('Connessione Brevo da verificare.');p.append(button('Verifica collegamento Brevo',()=>task(async()=>{const r=await api('/functions/v1/gooddiner-brevo-status',{});health.textContent=!r.configured?'Chiave Brevo non configurata.':('Dominio: '+(r.domain_authenticated?'autenticato':'da autenticare')+' · Mittente: '+(r.sender_verified?'verificato':'da verificare')+' · '+(r.transport_ready?'Collegamento verificato.':'Collegamento incompleto.')+' Invio massivo non ancora attivo.')}),'primary'),health);
const f=el('form');const field=(label,input)=>{const l=el('label',label);l.append(input);f.append(l);return input};const select=(label,values)=>{const s=el('select');for(const [v,l] of values){const o=el('option',l);o.value=v;s.append(o)}return field(label,s)};
const cat=select('Tipo',[['news','Novità e offerte (solo iscritti)'],['service','Comunicazione indispensabile al servizio']]);
const aud=select('Destinatari',[['all','Tutti gli aventi diritto'],['customers','Clienti'],['merchants','Ristoratori verificati']]);
const subject=field('Oggetto',el('input'));subject.required=true;subject.minLength=3;subject.maxLength=120;
const body=field('Messaggio',el('textarea'));body.required=true;body.minLength=10;body.maxLength=6000;body.rows=8;
const reason=field('Motivo indispensabile (non promozionale)',el('textarea'));reason.minLength=10;reason.maxLength=500;reason.parentNode.hidden=true;cat.onchange=()=>{reason.parentNode.hidden=cat.value!=='service';reason.required=cat.value==='service'};
const target=info('Destinatari da calcolare.');const payload=()=>({category:cat.value,audience:aud.value,subject:subject.value,body:body.value,service_reason:reason.value});
f.append(button('Calcola destinatari',()=>task(async()=>{const r=await emailCampaignRPC('preview',payload());target.textContent=r.recipients+' destinatari idonei (stima attuale)'})),target,button('Salva bozza',()=>task(async()=>{if(!f.reportValidity())return;const r=await emailCampaignRPC('save',payload());emailDrafts=await emailCampaignRPC('list');render();message('Bozza salvata. '+r.recipients+' destinatari idonei; nessuna email inviata.')}),'primary'));f.onsubmit=e=>e.preventDefault();p.append(f,button('Carica bozze',()=>task(async()=>{emailDrafts=await emailCampaignRPC('list');render()})));
for(const x of emailDrafts?.drafts||[]){const a=item(x.subject,'Bozza',dt(x.created_at)+' · '+x.category+' · '+x.audience);a.append(info(x.body));a.append(button('Elimina bozza',()=>{if(confirm('Eliminare questa bozza?'))task(async()=>{emailDrafts=await emailCampaignRPC('delete',{id:x.id});render()})},'danger'));p.append(a)}return p}

function render(){if(!data)return;updateStudioBell();const v=$('view');v.replaceChildren();$('title').textContent=labels[tab];$('updated').textContent='Dati dal database • '+dt(new Date());document.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===tab);b.setAttribute('aria-current',b.dataset.tab===tab?'page':'false')});
if(tab==='notifications'){v.append(studioNoticesPanel());return}
if(tab==='home'){const g=el('div',undefined,'grid'),metrics=[['Clienti','customers'],['Ristoratori','merchants'],['Locali','restaurants'],['Richieste in attesa','pending'],['Visite registrate','visits'],['Recensioni','reviews'],['Inviti attivi','invites'],['Nuovi account · 7 gg','new7']];metrics.forEach(([label,k])=>{const c=el('div',undefined,'metric');c.append(el('span',label),el('strong',String(data.stats[k]??'—')));g.append(c)});v.append(g);const bookingPanel=panel('Prenotazioni GoodDiner');if(data.bookingStats){const bg=el('div',undefined,'grid');for(const [label,key] of [['Richieste totali','total'],['In attesa','pending'],['Confermate future','confirmed'],['Completate','completed'],['Mancate presentazioni','no_show'],['Con buono sconto','discounted'],['Coperti confermati futuri','covers'],['Locali configurati','venues']]){const c=el('div',undefined,'metric');c.append(el('span',label),el('strong',String(data.bookingStats[key]??'—')));bg.append(c)}bookingPanel.append(bg)}else bookingPanel.append(info('Statistiche prenotazioni non disponibili. Premi Aggiorna.'));v.append(bookingPanel);v.append(financePanel());v.append(billingPanel());const chart=panel('Attività · ultimi 14 giorni'), bars=el('div',undefined,'chart'),max=Math.max(1,...data.trend.flatMap(x=>[x.accounts,x.visits]));data.trend.forEach(x=>{const b=el('div',undefined,'bar');b.title=x.day+': '+x.accounts+' account, '+x.visits+' visite';for(const n of [x.accounts,x.visits]){const i=el('i');i.style.height=(n/max*100)+'%';b.append(i)}bars.append(b)});chart.append(info('Verde scuro: nuovi account · verde chiaro: visite'),bars,info(data.trend[0]?.day+' – '+data.trend.at(-1)?.day));v.append(chart);const t=panel('Da gestire');t.append(info(data.stats.pending+' richieste · '+data.stats.disputes+' contestazioni · '+data.stats.privacy+' richieste privacy'),button('Apri richieste',()=>{tab='requests';render()},'primary'));v.append(t);return}
if(tab==='requests'){const leads=panel('Richieste di invito');leads.append(info('Richieste commerciali senza account: la verifica e l’invito sono separati dall’attivazione del locale.'));if(studioInviteInfo?.ready!==true)leads.append(info('L’approvazione automatica e la consegna email sono ancora disabilitate.'));leads.append(button('Aggiorna stato inviti',()=>task(async()=>{await loadStudioInvites(false);await refresh()})));search(leads,data.leads||[],studioInviteItem);v.append(leads);const p=panel('Domande di attivazione');p.append(info('Verifica l’identità e la titolarità del locale prima di approvare. L’email confermata da sola non è sufficiente.'));search(p,data.applications,x=>{const a=item(x.restaurant_name,x.status,x.city+' · '+dt(x.created_at)+' · email '+(x.email_verified?'confermata':'non confermata'));a.dataset.noticeId=x.id;a.tabIndex=-1;if(x.status==='pending'){const approve=button('Approva',()=>modal('application_decide',x,true,'Approva ristoratore',true),'primary');approve.disabled=!x.email_verified;actions(a,approve,button('Rifiuta',()=>modal('application_decide',x,false,'Rifiuta richiesta'),'danger'))}return a});v.append(p);return}
if(tab==='invites'){const p=panel('Nuovo invito monouso');p.append(info('Il codice è mostrato una sola volta. Invia al ristoratore tramite un canale privato.'));const select=el('select');for(const [n,l] of [[24,'24 ore'],[72,'3 giorni'],[168,'7 giorni']]){const o=el('option',l);o.value=n;select.append(o)}select.value='168';p.append(select,button('Genera codice',()=>task(async()=>{const r=await rpc('invite_create',{hours:Number(select.value)});issued=r.code;await refresh()}),'primary'));if(issued){p.append(el('p','Codice appena creato'),el('code',issued,'code'),button('Copia codice',()=>navigator.clipboard.writeText(issued).then(()=>message('Codice copiato.')).catch(()=>message('Seleziona e copia il codice manualmente.'))))}v.append(p);const h=panel('Storico inviti');list(h,data.invites,x=>{const a=item('Invito '+x.id.slice(0,8),x.status,'Creato '+dt(x.created_at)+' · scade '+dt(x.expires_at));if(x.status==='active')a.append(button('Revoca',()=>{if(confirm('Revocare questo invito?'))task(async()=>{await rpc('invite_revoke',{id:x.id});issued=null;await refresh()})},'danger'));return a});v.append(h);return}
const tabs=el('div',undefined,'tabs');for(const [key,label] of Object.entries({restaurants:'Locali',disputes:'Contestazioni',privacy:'Privacy',leads:'Contatti',editions:'DinerPass',email:'Email',audit:'Registro'})){const b=button(label,()=>{tool=key;render()},tool===key?'active':'');tabs.append(b)}v.append(tabs);if(tool==='editions'){v.append(editionsPanel());return;}if(tool==='email'){v.append(emailCampaignPanel());return;}const p=panel({restaurants:'Ristoranti e licenze',disputes:'Contestazioni clienti',privacy:'Richieste privacy',leads:'Contatti commerciali',audit:'Registro attività'}[tool]);search(p,data[tool],x=>{if(tool==='restaurants'){const a=item(x.name,x.license_status,x.city+' · scadenza '+dt(x.active_until));a.append(button('Gestisci licenza',()=>modal('license_set',x,null,'Modifica licenza')));return a}if(tool==='disputes'){const a=item('Contestazione '+x.id.slice(0,8),x.status,dt(x.created_at)+' · '+x.reason);a.dataset.noticeId=x.id;a.tabIndex=-1;if(x.status==='pending')actions(a,button('Accogli',()=>modal('dispute_decide',x,true,'Accogli contestazione')),button('Respingi',()=>modal('dispute_decide',x,false,'Respingi contestazione')));return a}if(tool==='privacy'){const a=item(x.request_kind,x.status,dt(x.created_at));a.dataset.noticeId=x.id;a.tabIndex=-1;a.append(info('Consultazione e presa in carico: esegui la richiesta tramite la procedura privacy prima di chiuderla.'));if(['received','in_review'].includes(x.status))actions(a,button('Segna risolta',()=>modal('privacy_close',x,true,'Conferma richiesta già eseguita')),button('Rifiuta',()=>modal('privacy_close',x,false,'Rifiuta richiesta privacy')));return a}if(tool==='leads')return item(x.restaurant_name,x.status,x.city+' · '+dt(x.created_at));return item(x.action,'Registrato',dt(x.created_at)+(x.target?' · '+x.target:''))});v.append(p,info('Elenchi recenti: fino a 200 richieste, inviti e locali; fino a 100 per gli altri strumenti. Le statistiche sono totali.'))}

bootStudio();
