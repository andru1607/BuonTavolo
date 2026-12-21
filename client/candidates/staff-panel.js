/* QA candidate, not loaded by the production application. RPC adapter must use authenticated server session. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.GoodDinerStaffPanel=factory();})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const tokenValid=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const dateValid=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
function todayRome(){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('-');}
function mountStaffPanel(root,{rpc,session,mode,venueId=null,confirmAction=()=>false}){
 if(!root||typeof rpc!=='function'||typeof session!=='function'||!['owner','staff'].includes(mode)||mode==='owner'&&!uuid(venueId))throw Error('Invalid candidate context');
 const doc=root.ownerDocument,start=session();
 if(!start?.id||start.epoch==null)throw Error('Verified session required');
 let alive=true,seq=0,pending=false,roster=null,assigned=null,rows=null,day=todayRome(),invitation=null,status='Caricamento…';
 const isCurrent=()=>{const s=session();return alive&&!doc.hidden&&s?.id===start.id&&s?.epoch===start.epoch;};
 const h=(tag,value,attrs={})=>{const el=doc.createElement(tag);if(value!=null)el.textContent=String(value);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));return el;};
 function btn(label,fn){const b=h('button',label,{type:'button',class:'btn btn-outline'});b.disabled=pending;b.addEventListener('click',()=>void fn());return b;}
 function field(label,type,name,value=''){const l=h('label',label),i=h('input',null,{type,name});i.value=value;l.append(i);return {label:l,input:i};}
 function erase(){roster=null;assigned=null;rows=null;invitation=null;root.replaceChildren();}
 function invalidate(){seq++;pending=false;erase();}
 function draw(){
  root.replaceChildren();if(!isCurrent()){erase();return;}
  root.append(h('h2',mode==='owner'?'Responsabili di sala':'La mia agenda'),h('p','Accesso limitato alla sede assegnata. Nessun accesso a pagamenti, gestione account o reputazione.'));
  root.append(h('p',status,{role:'status','aria-live':'polite'}));
  if(mode==='owner'){
   if(roster){
    const email=field('Email verificata del responsabile','email','staff-email');
    email.input.maxLength=254;email.input.autocomplete='off';
    root.append(email.label,btn('Crea invito',()=>operation(async call=>{
     const value=email.input.value.trim().toLowerCase();
     if(!/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(value)||value.length>254)throw Error('validation');
     const r=await call('gooddiner_staff_invite_create',{p_restaurant:venueId,p_email:value});
     if(!r||!uuid(r.invite_id)||!tokenValid(r.token)||!Number.isFinite(Date.parse(r.expires_at)))throw Error('receipt');
     invitation={token:r.token,expires:r.expires_at};await readOwner(call);status='Invito creato. Copia il codice una sola volta e consegnalo direttamente alla persona autorizzata.';
    })));
    if(invitation){const code=h('code',invitation.token,{'data-staff-invite-code':'1'});root.append(h('p','Codice monouso. Non viene conservato nel dispositivo.'),code,btn('Nascondi codice',()=>{invitation=null;draw();}));}
    root.append(h('h3','Inviti in attesa'));
    if(!roster.invites.length)root.append(h('p','Nessun invito in attesa.'));
    for(const i of roster.invites){const box=h('section',null,{class:'card stack'});box.append(h('p','Invito '+i.id.slice(0,8)+' · scade '+new Date(i.expires_at).toLocaleString('it-IT',{timeZone:'Europe/Rome'})),btn('Annulla invito',()=>revoke(i.id,null)));root.append(box);}
    root.append(h('h3','Responsabili attivi'));
    if(!roster.assignments.length)root.append(h('p','Nessun responsabile assegnato.'));
    for(const s of roster.assignments){const box=h('section',null,{class:'card stack'});box.append(h('strong',s.display_name||'Responsabile di sala'),btn('Revoca accesso',()=>revoke(null,s.id)));root.append(box);}
   }
  }else if(assigned){
   const f=field('Giorno','date','staff-day',day);
   root.append(f.label,btn('Carica agenda',()=>operation(async call=>{if(!dateValid(f.input.value))throw Error('validation');day=f.input.value;await readStaff(call);status='Agenda aggiornata.';})));
   if(rows){root.append(h('h3','Prenotazioni della sede'));if(!rows.bookings.length)root.append(h('p','Nessuna prenotazione per il giorno selezionato.'));for(const b of rows.bookings){const box=h('section',null,{class:'card stack'});box.append(h('strong',b.booking_name),h('p',new Date(b.starts_at).toLocaleString('it-IT',{timeZone:'Europe/Rome'})+' · '+b.party+' persone · '+b.status));root.append(box);}if(rows.truncated)root.append(h('p','Elenco limitato alle prime 500 prenotazioni.'));}
  }else if(!pending){
   const f=field('Codice di invito','text','staff-token');f.input.maxLength=64;f.input.autocomplete='off';f.input.spellcheck=false;
   root.append(f.label,btn('Accetta invito',()=>operation(async call=>{const token=f.input.value.trim();if(!tokenValid(token))throw Error('validation');const r=await call('gooddiner_staff_invite_accept',{p_token:token});if(!uuid(r?.assignment_id)||!uuid(r?.restaurant_id))throw Error('receipt');await readStaff(call,r.restaurant_id);status='Invito accettato.';})));
  }
  root.append(btn('Aggiorna',refresh));
 }
 async function readOwner(call){
  const r=await call('gooddiner_staff_roster',{p_restaurant:venueId});
  if(r?.restaurant_id!==venueId||!Array.isArray(r.invites)||r.invites.length>100||!Array.isArray(r.assignments)||r.assignments.length>100||r.invites.some(i=>!uuid(i?.id)||!Number.isFinite(Date.parse(i.expires_at)))||r.assignments.some(s=>!uuid(s?.id)||typeof s.display_name!=='string'))throw Error('receipt');
  roster={invites:r.invites.map(i=>({id:i.id,expires_at:i.expires_at})),assignments:r.assignments.map(s=>({id:s.id,display_name:s.display_name.slice(0,80)}))};
 }
 async function readStaff(call,expected=null){
  const ctx=await call('gooddiner_staff_context',{});
  if(!ctx||ctx.restaurant_id!==null&&!uuid(ctx.restaurant_id)||expected&&ctx.restaurant_id!==expected)throw Error('receipt');
  assigned=ctx.restaurant_id;rows=null;if(!assigned)return;
  const r=await call('gooddiner_staff_agenda',{p_restaurant:assigned,p_day:day});
  if(!r||typeof r.truncated!=='boolean'||!Array.isArray(r.bookings)||r.bookings.length>500||r.bookings.some(b=>!uuid(b?.id)||b.restaurant_id!==assigned||!Number.isFinite(Date.parse(b.starts_at))||!Number.isInteger(b.party)||b.party<1||typeof b.booking_name!=='string'||typeof b.status!=='string'))throw Error('receipt');
  rows={truncated:r.truncated,bookings:r.bookings.map(b=>({id:b.id,booking_name:b.booking_name.slice(0,120),starts_at:b.starts_at,party:b.party,status:b.status.slice(0,40)}))};
 }
 async function operation(task){
  if(pending||!isCurrent()){if(!isCurrent())erase();return;}
  const ticket=++seq;pending=true;invitation=null;status='Operazione in corso…';
  // Disable controls without replacing the input that the task is reading.
  for(const el of root.querySelectorAll('button'))el.disabled=true;
  const statusNode=root.querySelector('[role=status]');if(statusNode)statusNode.textContent=status;
  const check=()=>isCurrent()&&ticket===seq;
  const call=async(name,args)=>{if(!check())throw Error('stale');const result=await rpc(name,args);if(!check())throw Error('stale');return result;};
  try{await task(call);}
  catch{if(check()){roster=null;assigned=null;rows=null;invitation=null;status='Operazione non verificata. Aggiorna lo stato prima di riprovare.';}}
  finally{if(check()){pending=false;draw();}else if(!isCurrent())erase();}
 }
 function refresh(){return operation(async call=>{if(mode==='owner')await readOwner(call);else await readStaff(call);status='Stato aggiornato.';});}
 function revoke(invite,assignment){if(!isCurrent()||!confirmAction())return;return operation(async call=>{const ok=await call('gooddiner_staff_revoke',{p_restaurant:venueId,p_invite:invite,p_assignment:assignment});if(ok!==true)throw Error('receipt');await readOwner(call);status='Accesso o invito revocato.';});}
 const onVisibility=()=>{if(doc.hidden)invalidate();else if(isCurrent()){status='Aggiorna per consultare lo stato.';draw();}};
 doc.addEventListener('visibilitychange',onVisibility);draw();void refresh();
 return {refresh,dispose(){alive=false;invalidate();doc.removeEventListener('visibilitychange',onVisibility);}};
}
return {mountStaffPanel};
});
