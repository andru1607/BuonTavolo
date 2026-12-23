'use strict';
const assert=require('node:assert/strict');
const {createClient,signupMetadata}=require('../client/candidates/welcome-reward-runtime.js');
const QR=require('../client/candidates/welcome-qr-attribution.js');
require('../qr-core.js');
const A='30000000-0000-4000-8000-000000000001',B='30000000-0000-4000-8000-000000000002',U='10000000-0000-4000-8000-000000000001',C='40000000-0000-4000-8000-000000000001';
const link=QR.makeLink(A,'a'.repeat(64));
assert.ok(link.length<=170);
assert.match(globalThis.GoodDinerQR.svg(link),/<svg/);
assert.equal(QR.materialLink('flyer',A,link),link);
assert.equal(QR.materialLink('sticker',A,link),link);
for(const format of ['instagram','facebook','story','unknown'])assert.throws(()=>QR.materialLink(format,A,link));
assert.throws(()=>QR.materialLink('flyer',B,link));
assert.throws(()=>QR.materialLink('sticker',A,'https://www.gooddiner.it/?gd_invite='+A+'&gd_source=flyer'));
assert.deepEqual(signupMetadata('https://www.gooddiner.it/',null),{});
assert.deepEqual(signupMetadata(link.replace('flyer','social'),{id:A,channel:'social'}),{gd_marketing_restaurant:A,gd_marketing_channel:'social'});
// Execute the actual artwork function using synthetic venue, actual QR encoder, and no DOM/network.
const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../official.js'),'utf8');
const artwork=source.slice(source.indexOf('function marketingArt('),source.indexOf('function marketingPreview('));
const render=new Function('marketingFormats','state','welcomeReleaseGate','window','marketingLink','marketingWatermarkPaths',artwork+';return marketingArt;')({flyer:{w:1748,h:2480},sticker:{w:1181,h:1181},story:{w:1080,h:1920}},{},true,{GoodDinerQR:globalThis.GoodDinerQR,GoodDinerWelcomeQR:QR},(r,c)=>'https://www.gooddiner.it/?gd_invite='+r.id+'&gd_source='+c,'');
for(const format of ['flyer','sticker']){
 const svg=render({id:A,name:'Ristorante QA'},format,link);
 assert.match(svg,/Primo premio da 5 presenze positive/);
 assert.match(svg,/SOLO PRIMI 500 NUOVI ISCRITTI QR/);
 assert.match(svg,/Scansiona e registrati per il bonus/);
 const encoded=globalThis.GoodDinerQR.svg(link);assert.ok(svg.includes(encoded.slice(encoded.indexOf('>')+1)), 'complete identical encoded QR body');
 assert.doesNotMatch(render({id:A,name:'Ristorante QA'},format),/Primo premio da 5 presenze positive/);
}
assert.throws(()=>render({id:A,name:'Ristorante QA'},'story',link));
console.log('WELCOME_MATERIAL_PASS actual artwork for A5 and sticker; social and legacy excluded; QR encoder executed');
assert.deepEqual(signupMetadata(link,{id:A,channel:'flyer'}),QR.metadata(link));
assert.deepEqual(signupMetadata(link,{id:B,channel:'flyer'}),{gd_marketing_restaurant:B,gd_marketing_channel:'flyer'});
assert.deepEqual(signupMetadata(link,{id:A,channel:'social'}),{gd_marketing_restaurant:A,gd_marketing_channel:'social'});
let c={id:U,epoch:1,role:'merchant',venue:A},calls=[],reply,hold;
const client=createClient({context:()=>c,rpc:async(name,args)=>{calls.push({name,args});if(hold)await hold;return {data:reply,error:null};}});
(async()=>{
 reply={restaurant_id:A,coffee:true,discount:false,campaign_id:C,slots_remaining:499};assert.equal((await client.marketing()).campaign_id,C);
 reply={restaurant_id:B,coffee:true,discount:false,campaign_id:C,slots_remaining:499};await assert.rejects(client.marketing(),/WELCOME_RECEIPT/);
 reply={restaurant_id:A,coffee:true,discount:false,campaign_id:C,slots_remaining:499,token:'a'.repeat(64)};await assert.rejects(client.marketing(),/WELCOME_RECEIPT/);
 reply={restaurant_id:A,campaign_id:C,token:'a'.repeat(64)};assert.equal((await client.campaign()).link,link);assert.equal(calls.at(-1).args.p_replace,false);
 reply={restaurant_id:A,campaign_id:C};assert.equal((await client.reprint(link)).link,link);
 const count=calls.length;await assert.rejects(client.reprint(QR.makeLink(B,'a'.repeat(64))),/WELCOME_INPUT/);assert.equal(calls.length,count);
 c={...c,role:'customer',venue:null};await assert.rejects(client.marketing(),/WELCOME_CONTEXT/);
 reply={available:false};assert.deepEqual(await client.progress(),{available:false});
 reply={available:false,legacy:true};assert.deepEqual(await client.progress(),{available:false,legacy:true});
 reply={available:false,legacy:'true'};assert.deepEqual(await client.progress(),{available:false});
 reply={available:true,welcome:true,threshold:10,positive:0,venues:[],awards:[]};await assert.rejects(client.progress(),/WELCOME_RECEIPT/);
 let release;hold=new Promise(r=>release=r);reply={available:false};const pending=client.progress();c={...c,epoch:2};release();await assert.rejects(pending,/WELCOME_STALE/);
 // Exercise the real async artwork export, including the final check after image decoding.
 const downloadSource=source.slice(source.indexOf('async function marketingDownload('),source.indexOf('function publicationPrompt('));
 let image,clicks=0,live=true,revoked=[];
 class DelayedImage{set src(value){image=this;}}
 const fakeURL={createObjectURL:()=> 'blob:fixture',revokeObjectURL:value=>revoked.push(value)};
 const fakeDocument={createElement:tag=>tag==='canvas'?{getContext:()=>({drawImage(){}})}:{click(){clicks++;},remove(){}},body:{append(){}}};
 const download=new Function('marketingFormats','state','accountLoadGeneration','venueScopeGeneration','verifiedRestaurant','welcomeReleaseGate','window','marketingArt','Blob','URL','Image','document','marketingPDF','setTimeout',downloadSource+';return marketingDownload;')({flyer:{physical:true,w:100,h:100}},{user:{id:U},side:'merchant'},1,1,()=>({id:A}),true,{GoodDinerWelcomeQR:QR},()=>'<svg/>',Blob,fakeURL,DelayedImage,fakeDocument,()=>new Blob(['pdf']),()=>{});
 const venue={id:A,name:'QA'};
 const staleDownload=download(venue,'flyer',false,link,()=>live);
 live=false;image.onload();
 await assert.rejects(staleDownload,/WELCOME_STALE/);assert.equal(clicks,0);
 live=true;const freshDownload=download(venue,'flyer',false,link,()=>live);image.onload();await freshDownload;assert.equal(clicks,1);
 const ordinaryDownload=download(venue,'flyer',false);image.onload();await ordinaryDownload;assert.equal(clicks,2);
 await assert.rejects(download(venue,'flyer',true,link),/Formato o locale non valido/);assert.equal(clicks,2);
 assert.ok(revoked.length>=3);
 console.log('WELCOME_EXPORT_GUARD_PASS delayed PDF rejected after invalidation; current PDF and ordinary export succeed');
 console.log('WELCOME_RUNTIME_PASS guarded signup metadata, QR encoding, scoped receipts, no accidental rotation, stale identity denied');
})().catch(e=>{console.error(e.message);process.exitCode=1;});

