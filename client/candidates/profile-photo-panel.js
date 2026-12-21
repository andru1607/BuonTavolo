/* QA candidate. Local preview only. No account data, upload, persistent cache or sharing. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.GoodDinerPhotoPanel=factory();})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
function mountPhotoPanel(root,{prepare,session}){
 if(!root||typeof prepare!=='function'||typeof session!=='function')throw Error('Invalid photo context');
 const doc=root.ownerDocument,w=doc.defaultView,start=session();
 if(!start?.id||start.epoch==null)throw Error('Verified session required');
 let alive=true,generation=0,url=null;
 const current=()=>{const s=session();return alive&&!doc.hidden&&s?.id===start.id&&s?.epoch===start.epoch;};
 const node=(tag,txt,attrs={})=>{const n=doc.createElement(tag);if(txt!=null)n.textContent=txt;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
 const picture=node('img',null,{alt:'Anteprima della foto del profilo',width:'112',height:'112'});picture.hidden=true;picture.style.cssText='object-fit:cover;border-radius:50%;max-width:100%';
 const placeholder=node('span','Foto non selezionata');
 const feedback=node('p','Nessun caricamento effettuato.',{role:'status','aria-live':'polite'});
 const remove=node('button','Rimuovi foto',{type:'button',class:'btn btn-outline'});remove.disabled=true;
 function reset(message='Foto rimossa. Nessun dato conservato.'){generation++;if(url)w.URL.revokeObjectURL(url);url=null;picture.removeAttribute('src');picture.hidden=true;placeholder.hidden=false;remove.disabled=true;feedback.textContent=message;}
 async function choose(file){
  if(!file||!current())return;const ticket=++generation;feedback.textContent='Preparazione della foto…';
  try{
   const blob=await prepare(file);
   if(!current()||ticket!==generation)return;
   if(blob?.type!=='image/jpeg'||!Number.isInteger(blob.size)||blob.size<1||blob.size>200000)throw Error('Foto non valida.');
   const next=w.URL.createObjectURL(blob);if(url)w.URL.revokeObjectURL(url);url=next;picture.src=url;picture.hidden=false;placeholder.hidden=true;remove.disabled=false;feedback.textContent='Anteprima pronta. La foto è soltanto su questo dispositivo e non è stata salvata o condivisa.';
  }catch{if(current()&&ticket===generation)feedback.textContent='Foto non elaborata. Scegli un JPEG, PNG o WebP valido.';}
 }
 function filePicker(text,camera){const label=node('label',text),input=node('input',null,{type:'file',accept:'image/jpeg,image/png,image/webp'});input.name=camera?'profile-camera':'profile-gallery';if(camera)input.setAttribute('capture','user');label.append(input);input.addEventListener('change',()=>{const file=input.files?.[0];if(file)void choose(file).finally(()=>{if(input.files?.[0]===file)input.value='';});});return label;}
 remove.addEventListener('click',()=>reset());
 root.replaceChildren(node('h2','Foto profilo (facoltativa)'),node('p','Fatti riconoscere più facilmente. Puoi scegliere una foto o lasciare le iniziali. In questa prova la foto non viene condivisa con il ristorante.'),placeholder,picture,filePicker('Scegli dalla galleria',false),filePicker('Scatta una foto',true),remove,feedback);
 const onHide=()=>{if(doc.hidden)reset('Anteprima rimossa per proteggere la privacy.');};doc.addEventListener('visibilitychange',onHide);
 return {dispose(){alive=false;reset();root.replaceChildren();doc.removeEventListener('visibilitychange',onHide);}};
}
return {mountPhotoPanel};
});
