/* Candidate transport, not wired to real account UI. No token or image persistence. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.GoodDinerPhotoTransport=factory();})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function createTransport({getIdentity,fetchImpl=fetch,origin,createURL,revokeURL}){
 if(typeof getIdentity!=='function'||typeof createURL!=='function'||typeof revokeURL!=='function'||new URL(origin).origin!==origin||!origin.startsWith('https://'))throw Error('Invalid photo transport');
 let generation=0,controller=null,url=null;
 function clear(){generation++;controller?.abort();controller=null;if(url){revokeURL(url);url=null;}}
 async function run(op,arg){
  if(!['put','remove','grant','revoke','self','visit'].includes(op))throw Error('Operazione non valida.');
  clear();const g=generation,c=new AbortController();controller=c;
  const identity=await getIdentity();
  if(g!==generation||!UUID.test(identity?.id||'')||!identity?.token)throw Error('Accedi nuovamente.');
  let body,content;
  if(op==='put'){if(arg?.type!=='image/jpeg'||arg.size<5||arg.size>200000)throw Error('Foto non valida.');body=arg;content='image/jpeg';}
  if(['grant','revoke','visit'].includes(op)){const visit=op==='grant'?arg?.visit_id:arg;if(!UUID.test(visit||'')||(op==='grant'&&!UUID.test(arg?.revision||'')))throw Error('Visita o foto non valida.');body=JSON.stringify(op==='grant'?{visit_id:visit,revision:arg.revision}:{visit_id:visit});content='application/json';}
  const headers={Authorization:'Bearer '+identity.token};if(content)headers['Content-Type']=content;
  const timer=setTimeout(()=>c.abort(),10000);
  try{
   const response=await fetchImpl(origin+'/api/profile-photo/'+op,{method:'POST',headers,body,credentials:'omit',cache:'no-store',redirect:'error',signal:c.signal});
   const read=['self','visit'].includes(op);
   if(g!==generation)throw Error('Operazione annullata.');
   if((await getIdentity())?.id!==identity.id||g!==generation)throw Error('Account cambiato.');
   if(read&&response.status===404)return null;
   if(!response.ok)throw Error(response.status===429?'Troppi tentativi. Riprova più tardi.':'Foto non disponibile. Riprova.');
   if(read){if(response.headers.get('content-type')!=='image/jpeg')throw Error('Risposta non valida.');const blob=await response.blob();if(blob.size<5||blob.size>200000||g!==generation||(await getIdentity())?.id!==identity.id||g!==generation)throw Error('Foto non disponibile.');url=createURL(blob);return url;}
   if(op==='put'){const data=await response.json();if(!UUID.test(data?.revision||'')||g!==generation||(await getIdentity())?.id!==identity.id||g!==generation)throw Error('Salvataggio da verificare.');return data.revision;}
   if(response.status!==204)throw Error('Risposta non valida.');return true;
  }finally{clearTimeout(timer);if(controller===c)controller=null;}
 }
 return {run,clear};
}
return {createTransport};
});
