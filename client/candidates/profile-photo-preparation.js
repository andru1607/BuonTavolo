/* Candidate only: local profile-photo preparation, not connected to upload or UI. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.GoodDinerPhotoPreparation=factory();})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const maxInput=15_000_000,maxPixels=40_000_000,maxSide=512,maxOutput=200_000;
const prefix=(bytes,signature,offset=0)=>signature.every((v,i)=>bytes[offset+i]===v);
function validSignature(type,bytes){
 if(type==='image/jpeg')return prefix(bytes,[255,216,255]);
 if(type==='image/png')return prefix(bytes,[137,80,78,71,13,10,26,10]);
 if(type==='image/webp')return prefix(bytes,[82,73,70,70])&&prefix(bytes,[87,69,66,80],8);
 return false;
}
async function prepareProfilePhoto(file,env=globalThis){
 if(!file||!Number.isSafeInteger(file.size)||file.size<=0||file.size>maxInput||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Scegli una foto JPEG, PNG o WebP fino a 15 MB. Se necessario, esporta la foto HEIC come JPEG.');
 const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
 if(!validSignature(file.type,bytes))throw Error('Il contenuto della foto non corrisponde al formato selezionato.');
 const url=env.URL.createObjectURL(file);
 let img=null;
 try{
  img=new env.Image();
  await new Promise((resolve,reject)=>{
   let finished=false,timer;
   const done=(error)=>{if(finished)return;finished=true;env.clearTimeout(timer);img.onload=null;img.onerror=null;error?reject(error):resolve();};
   timer=env.setTimeout(()=>done(Error('Elaborazione della foto scaduta. Riprova.')),10000);
   img.onload=()=>done();img.onerror=()=>done(Error('Immagine non leggibile.'));
   try{img.src=url;}catch{done(Error('Immagine non leggibile.'));}
  });
  const w=img.naturalWidth,h=img.naturalHeight;
  if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||w*h>maxPixels)throw Error('Immagine non valida o troppo grande.');
  const crop=Math.min(w,h),side=Math.min(maxSide,crop),canvas=env.document.createElement('canvas');
  canvas.width=side;canvas.height=side;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Elaborazione foto non disponibile.');
  ctx.fillStyle='#F7F1E8';ctx.fillRect(0,0,side,side);
  ctx.drawImage(img,Math.floor((w-crop)/2),Math.floor((h-crop)/2),crop,crop,0,0,side,side);
  for(const quality of [.86,.72,.58,.44,.32]){
   const blob=await new Promise((resolve,reject)=>{
    let settled=false;const finish=(error,value)=>{if(settled)return;settled=true;env.clearTimeout(timer);error?reject(error):resolve(value);};
    const timer=env.setTimeout(()=>finish(Error('Conversione foto scaduta. Riprova.')),5000);
    try{canvas.toBlob(value=>finish(null,value),'image/jpeg',quality);}catch{finish(Error('Conversione foto non disponibile.'));}
   });
   if(blob?.type==='image/jpeg'&&blob.size>0&&blob.size<=maxOutput){const signature=new Uint8Array(await blob.slice(0,3).arrayBuffer());if(validSignature('image/jpeg',signature))return blob;}
  }
  throw Error('Foto troppo grande o non convertibile.');
 }finally{if(img){img.onload=null;img.onerror=null;}env.URL.revokeObjectURL(url);}
}
return {prepareProfilePhoto,validSignature};
});
