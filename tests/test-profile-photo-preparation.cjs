'use strict';
const assert=require('node:assert/strict');
const {prepareProfilePhoto,validSignature}=require('../client/candidates/profile-photo-preparation.js');
function input(type='image/jpeg',bytes=[255,216,255,1],size=4){const blob=new Blob([Uint8Array.from(bytes)],{type});return {type,size,slice:(...args)=>blob.slice(...args)};}
function harness({width=1200,height=800,broken=false,outputs=[300000,1000],noContext=false}={}){
 const calls=[],released=[],sizes=[];
 class Image{constructor(){this.naturalWidth=width;this.naturalHeight=height;}set src(v){queueMicrotask(()=>broken?this.onerror?.():this.onload?.());}}
 const canvas={width:0,height:0,getContext:()=>noContext?null:{fillRect(){},drawImage(...a){calls.push(a.slice(1));}},toBlob(cb,type,q){sizes.push(q);const n=outputs.shift()??0;const b=new Uint8Array(n);if(n>=3)b.set([255,216,255]);cb(new Blob([b],{type}));}};
 const env={Image,URL:{createObjectURL:()=>{calls.push('url');return 'blob:fixture';},revokeObjectURL:u=>released.push(u)},document:{createElement:()=>canvas},setTimeout,clearTimeout};
 return {env,calls,released,sizes,canvas};
}
(async()=>{
 assert.ok(validSignature('image/png',Uint8Array.from([137,80,78,71,13,10,26,10])));
 assert.ok(validSignature('image/webp',Uint8Array.from([82,73,70,70,0,0,0,0,87,69,66,80])));
 let h=harness(),out=await prepareProfilePhoto(input(),h.env);assert.equal(out.size,1000);assert.equal(out.type,'image/jpeg');assert.deepEqual(h.calls[1],[200,0,800,800,0,0,512,512]);assert.equal(h.sizes.length,2);assert.deepEqual(h.released,['blob:fixture']);
 h=harness({width:200,height:300,outputs:[1000]});await prepareProfilePhoto(input(),h.env);assert.equal(h.canvas.width,200);assert.equal(h.canvas.height,200);
 for(const bad of [input('image/svg+xml'),input('image/jpeg',[60,115,118,103]),input('image/jpeg',[255,216,255],16_000_000)]){h=harness();await assert.rejects(prepareProfilePhoto(bad,h.env));assert.equal(h.calls.length,0);}
 for(const opts of [{broken:true},{width:10000,height:10000},{noContext:true},{outputs:[0,0,0,0,0]}]){h=harness(opts);await assert.rejects(prepareProfilePhoto(input(),h.env));assert.deepEqual(h.released,['blob:fixture']);}
 console.log('PASS profile photo candidate: type and signature, square crop, size limits, re-encoding and cleanup (mock canvas; no upload)');
})().catch(e=>{console.error(e);process.exitCode=1;});
