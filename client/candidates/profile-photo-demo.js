/* GoodDiner photo editor: explicit synthetic UI preview only; no network or persistent storage. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.GoodDinerPhotoDemo=factory();})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
function createEditor({prepare,createURL,revokeURL,allowed,onChange=()=>{}}){
 let saved=null,draft=null,serial=0,busy=false,error='',closed=false;
 const drop=url=>{if(url)revokeURL(url);};
 const active=()=>!closed&&allowed()===true;
 const snapshot=()=>({saved,draft,busy,error});
 const notify=()=>{if(active())onChange(snapshot());};
 function cancel(){serial++;busy=false;error='';drop(draft);draft=null;notify();}
 async function choose(file){
  if(!active()||!file)return false;
  cancel();const request=++serial;busy=true;notify();
  try{
   const blob=await prepare(file);
   if(request!==serial||!active())return false;
   if(!blob||blob.type!=='image/jpeg'||!Number.isSafeInteger(blob.size)||blob.size<1||blob.size>200000)throw Error('Foto non valida.');
   draft=createURL(blob);return true;
  }catch(e){if(request===serial&&active())error=String(e?.message||'Foto non disponibile.').slice(0,200);return false;}
  finally{if(request===serial){busy=false;notify();}}
 }
 function confirm(){if(!active()||busy||!draft)return false;drop(saved);saved=draft;draft=null;error='';notify();return true;}
 function remove(){if(!active())return false;cancel();drop(saved);saved=null;notify();return true;}
 function detach(){cancel();}
 function dispose(){serial++;closed=true;busy=false;drop(draft);drop(saved);draft=saved=null;error='';}
 return {choose,confirm,remove,cancel,detach,dispose,snapshot};
}
function mountPreview({allowed,prepare,env=globalThis}){
 let root=null,shared=false,lastSaved=null;
 const editor=createEditor({allowed,prepare,createURL:b=>env.URL.createObjectURL(b),revokeURL:u=>env.URL.revokeObjectURL(u),onChange:paint});
 function paint(s=editor.snapshot()){
  const revisionChanged=s.saved!==lastSaved;
  if(revisionChanged){shared=false;lastSaved=s.saved;}
  if(!root?.isConnected||!allowed())return;
  const share=root.querySelector('[data-photo-share]'),revoke=root.querySelector('[data-photo-revoke]'),consent=root.querySelector('[data-photo-consent]');
  if(revisionChanged)consent.checked=false;
  share.disabled=!s.saved||s.busy||!!s.draft||shared||!consent.checked;
  revoke.hidden=!shared;
  consent.disabled=!s.saved||s.busy||!!s.draft||shared;
  if(!s.saved||shared)consent.checked=false;
  root.querySelector('[data-photo-sharing-status]').textContent=shared?'Condivisione simulata attiva solo per la visita dimostrativa.':'Foto non condivisa.';
  const img=root.querySelector('[data-photo-image]'),fallback=root.querySelector('[data-photo-initials]');
  const url=s.draft||s.saved;
  if(url){img.src=url;img.hidden=false;}else{img.removeAttribute('src');img.hidden=true;}
  fallback.hidden=!!url;
  root.querySelector('[data-photo-status]').textContent=s.busy?'Preparazione della foto…':s.error|| (s.draft?'Anteprima pronta. Conferma o annulla.':s.saved?'Foto confermata in questa demo.':'Nessuna foto aggiunta.');
  root.querySelector('[data-photo-confirm]').disabled=s.busy||!s.draft;
  root.querySelector('[data-photo-cancel]').hidden=!s.draft&&!s.busy;
  root.querySelector('[data-photo-remove]').hidden=!s.saved;
  const cover=env.document.querySelector('.gd-profile-cover .gd-profile-avatar');
  if(cover){cover.querySelector('[data-photo-cover]')?.remove();const base=cover.querySelector('svg');if(base)base.style.display=s.saved?'none':'';if(s.saved){const photo=env.document.createElement('img');photo.src=s.saved;photo.alt='';photo.setAttribute('data-photo-cover','');cover.appendChild(photo);}}
 }
 function attach(next){
  editor.detach();root=next;
  if(!root||!allowed())return;
  root.innerHTML='<section class="card stack gd-photo-editor"><span class="label">FOTO PROFILO · ANTEPRIMA</span><h2>Fatti riconoscere più facilmente</h2><p>Ti consigliamo di aggiungere una foto per aiutare il personale del ristorante a riconoscerti durante le visite. La foto è facoltativa.</p><div class="gd-photo-preview"><img data-photo-image alt="Anteprima della foto" hidden><span data-photo-initials aria-hidden="true">CD</span></div><p class="small muted">Demo: la foto rimane in memoria su questo dispositivo fino alla chiusura o ricarica. Nessun caricamento, nessuna condivisione.</p><label class="btn btn-outline btn-block gd-photo-pick">Scegli dalla galleria<input type="file" accept="image/jpeg,image/png,image/webp" data-photo-file aria-label="Scegli una foto dalla galleria"></label><label class="btn btn-outline btn-block gd-photo-pick">Scatta una foto<input type="file" accept="image/jpeg,image/png,image/webp" capture="user" data-photo-file aria-label="Scatta una foto"></label><p class="small muted">JPEG, PNG o WebP, massimo 15 MB. Se necessario, esporta HEIC in JPEG.</p><p role="status" aria-live="polite" data-photo-status></p><button type="button" class="btn btn-dark btn-block" data-photo-confirm disabled>Conferma foto</button><button type="button" class="btn btn-outline btn-block" data-photo-cancel hidden>Annulla</button><button type="button" class="btn btn-outline btn-block" data-photo-remove hidden>Rimuovi foto</button><div class="stack" style="border-top:1px solid #e6dce9;padding-top:12px"><h3>Condividi per questa visita</h3><p class="small muted">Esempio: Ristorante demo 1, visita confermata. Proposta: visibile al titolare autorizzato per un massimo di due ore dall’arrivo, soltanto dopo il tuo consenso. Nessuna foto viene inviata in questa anteprima.</p><label><input type="checkbox" data-photo-consent> Acconsento a condividere la foto per questa visita dimostrativa.</label><button type="button" class="btn btn-outline btn-block" data-photo-share disabled>Autorizza questa visita</button><button type="button" class="btn btn-outline btn-block" data-photo-revoke hidden>Revoca condivisione</button><p role="status" aria-live="polite" data-photo-sharing-status></p></div></section>';
  for(const input of root.querySelectorAll('[data-photo-file]'))input.addEventListener('change',()=>{const file=input.files?.[0];if(file)void editor.choose(file).finally(()=>{if(input.files?.[0]===file)input.value='';});});
  root.querySelector('[data-photo-confirm]').addEventListener('click',()=>editor.confirm());
  root.querySelector('[data-photo-cancel]').addEventListener('click',()=>editor.cancel());
  root.querySelector('[data-photo-remove]').addEventListener('click',()=>editor.remove());
  root.querySelector('[data-photo-consent]').addEventListener('change',()=>paint());
  root.querySelector('[data-photo-share]').addEventListener('click',()=>{const s=editor.snapshot();if(allowed()&&s.saved&&!s.draft&&!s.busy&&!shared&&root.querySelector('[data-photo-consent]').checked){shared=true;paint();}});
  root.querySelector('[data-photo-revoke]').addEventListener('click',()=>{shared=false;root.querySelector('[data-photo-consent]').checked=false;paint();});
  paint();
 }
 env.addEventListener('pagehide',()=>editor.dispose(),{once:true});
 return {attach,dispose:()=>editor.dispose()};
}
return {createEditor,mountPreview};
});
