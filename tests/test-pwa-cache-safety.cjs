'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const src=fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8');
async function run(){
 const currentCache=src.match(/^const CACHE='(gooddiner-[^']+)';/m)?.[1];
 assert.ok(currentCache,'versioned GoodDiner cache must be declared');
 const handlers={},written=[],deleted=[],opened=[],network=[],preloaded=[];
 const origin='https://www.gooddiner.it';
 const self={location:{origin},addEventListener:(name,fn)=>handlers[name]=fn,skipWaiting:async()=>{},clients:{claim:async()=>{claimed=true}}};
 let claimed=false,fail=false,available=true,responseMode='basic',cached={cached:true},responseHeaders={};
 const cache={put:async(req)=>{written.push(typeof req==='string'?req:req.url);if(typeof req==='string')preloaded.push(new URL(req).pathname);},match:async()=>available?cached:undefined};
 const caches={open:async(name)=>{opened.push(name);return cache},keys:async()=>['gooddiner-old','unrelated',currentCache],delete:async(name)=>deleted.push(name)};
 const fetch=async(req,options)=>{network.push([typeof req==='string'?req:req.url,options?.cache]);if(fail)throw Error('offline');return {ok:responseMode!=='error',redirected:responseMode==='redirect',type:responseMode,headers:{get:n=>responseHeaders[n]||null,has:n=>Object.hasOwn(responseHeaders,n)},clone(){return this}}};
 class Response{constructor(body,options){this.body=body;this.status=options.status}}
 new Function('self','caches','fetch','URL','Response',src)(self,caches,fetch,URL,Response);
 const request=(url,method='GET',auth=false)=>({url,method,headers:{has:n=>auth&&n==='Authorization'}});
 const event=req=>{let result;handlers.fetch({request:req,respondWith:p=>{result=p}});return result};
 const blocked=[request(origin+'/?code=fixture'),request(origin+'/?gd_preview=merchant'),request(origin+'/?gd_notifications=1'),request(origin+'/official.js?v=1'),request(origin+'/api/private'),request(origin+'/account.html'),request(origin+'/studio/'),request(origin+'/official.js','GET',true),request(origin+'/','POST'),request('https://other.invalid/official.js')];
 for(const req of blocked)assert.equal(event(req),undefined);
 let installing;handlers.install({waitUntil:p=>{installing=p}});await installing;
 assert.ok(preloaded.includes('/official.css'));
 assert.ok(!preloaded.some(p=>p==='/'||p.endsWith('.html')||p.endsWith('.js')));
 for(const p of ['/','/index.html','/official.js','/config.js','/client-export.js','/qr-core.js','/turnstile.js','/auth-feedback.js','/install.js']){
  await event(request(origin+p));
  assert.deepEqual(network.at(-1),[origin+p,'no-store']);
  assert.ok(!written.includes(origin+p));
 }
 const beforeStyle=written.length;await event(request(origin+'/official.css'));await Promise.resolve();await Promise.resolve();
 assert.deepEqual(network.at(-1),[origin+'/official.css','no-store']);
 assert.equal(written.length,beforeStyle+1);assert.ok(written.includes(origin+'/official.css'));
 const initial=written.length;
 for(const mode of ['redirect','opaque','opaqueredirect','error']){responseMode=mode;await event(request(origin+'/official.css'));await Promise.resolve();assert.equal(written.length,initial)}
 responseMode='basic';
 for(const headers of [{'Cache-Control':'private, max-age=60'},{'Cache-Control':'max-age=0, no-store'},{'Vary':'Accept-Encoding, Cookie'},{'Vary':'Authorization'},{'Vary':'*'},{'Set-Cookie':'fixture'}]){
  responseHeaders=headers;await event(request(origin+'/official.css'));await Promise.resolve();await Promise.resolve();assert.equal(written.length,initial,'private response not cached');
 }
 responseHeaders={'Cache-Control':'no-store'};let reinstall;handlers.install({waitUntil:p=>{reinstall=p}});await reinstall;assert.equal(written.length,initial,'precache honors no-store');
 responseHeaders={};fail=true;
 for(const p of ['/','/index.html','/official.js','/config.js','/client-export.js','/qr-core.js','/turnstile.js','/auth-feedback.js','/install.js']){
  assert.equal((await event(request(origin+p))).status,503,'no stale executable shell: '+p);
 }
 assert.equal(await event(request(origin+'/official.css')),cached);
 available=false;assert.equal((await event(request(origin+'/official.css'))).status,503);
 let activation;handlers.activate({waitUntil:p=>{activation=p}});await activation;
 assert.deepEqual(deleted,['gooddiner-old']);assert.equal(claimed,true);
 assert.ok(opened.every(name=>name===currentCache));
}
run().then(()=>console.log('PASS PWA cache isolation and offline fallback')).catch(err=>{console.error(err);process.exitCode=1});
