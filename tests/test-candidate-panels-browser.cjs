'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium,webkit,devices}=require('playwright');
const files=['profile-photo-preparation.js','profile-photo-panel.js','staff-panel.js'].map(x=>path.resolve('client/candidates',x));
async function run(engine,profile,label){
 const browser=await engine.launch({headless:true});
 try{
  const context=await browser.newContext(profile);
  const origin='http://127.0.0.1:8769';
  await context.route('**/*',r=>r.request().url().startsWith(origin+'/')||r.request().url().startsWith('blob:'+origin+'/')?r.continue():r.abort());
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/robots.txt');
  await page.setContent('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:16px sans-serif;margin:12px}main{display:grid;gap:12px;max-width:100%}label{display:grid;gap:4px}input,button{box-sizing:border-box;min-height:44px;max-width:100%;font:inherit}code{overflow-wrap:anywhere}img{max-width:100%}</style><main id="panel"></main>');
  for(const f of files)await page.addScriptTag({path:f});
  const photo=await page.evaluate(async()=>{
   const canvas=document.createElement('canvas');canvas.width=900;canvas.height=600;const g=canvas.getContext('2d');g.fillStyle='#653a70';g.fillRect(0,0,900,600);g.fillStyle='#ecba70';g.fillRect(150,0,600,600);
   const png=await new Promise(r=>canvas.toBlob(r,'image/png'));const output=await GoodDinerPhotoPreparation.prepareProfilePhoto(new File([png],'synthetic.png',{type:'image/png'}));
   const u=URL.createObjectURL(output);try{const img=new Image();img.src=u;await img.decode();return {size:output.size,type:output.type,w:img.naturalWidth,h:img.naturalHeight,bytes:Array.from(new Uint8Array(await png.arrayBuffer()))};}finally{URL.revokeObjectURL(u);}
  });
  assert.equal(photo.type,'image/jpeg');assert.equal(photo.w,512);assert.equal(photo.h,512);assert.ok(photo.size>0&&photo.size<=200000);
  await page.evaluate(()=>{window.identity={id:'fixture',epoch:1};window.photoPanel=GoodDinerPhotoPanel.mountPhotoPanel(document.querySelector('#panel'),{prepare:GoodDinerPhotoPreparation.prepareProfilePhoto,session:()=>identity});});
  await page.locator('input[name=profile-gallery]').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from(photo.bytes)});
  await page.getByText('Anteprima pronta.',{exact:false}).waitFor();await page.locator('img').waitFor({state:'visible'});await page.waitForFunction(()=>{const img=document.querySelector('#panel img');return img?.complete&&img.naturalWidth===512&&img.naturalHeight===512;});assert.equal(await page.locator('img').evaluate(i=>i.naturalWidth),512);
  assert.equal(await page.locator('input[name=profile-camera]').getAttribute('capture'),'user');
  await page.getByRole('button',{name:'Rimuovi foto'}).click();await page.getByText('Foto rimossa.',{exact:false}).waitFor();assert.equal(await page.locator('img').getAttribute('src'),null);
  await page.locator('input[name=profile-gallery]').setInputFiles({name:'invalid.jpeg',mimeType:'image/jpeg',buffer:Buffer.from('<svg></svg>')});await page.getByText('Foto non elaborata.',{exact:false}).waitFor();
  await page.evaluate(()=>photoPanel.dispose());
  await page.evaluate(()=>{
   const A='00000000-0000-4000-8000-000000000001',I='00000000-0000-4000-8000-000000000002',S='00000000-0000-4000-8000-000000000003',B='00000000-0000-4000-8000-000000000004';
   window.staffFixture={A,I,S,B,calls:[],invites:[],assignments:[{id:S,display_name:'Responsabile QA'}],assigned:null,foreign:false};
   const f=staffFixture;
   window.staffRPC=async(name,p)=>{f.calls.push({name,p});
    if(name==='gooddiner_staff_roster')return {restaurant_id:A,invites:f.invites,assignments:f.assignments};
    if(name==='gooddiner_staff_invite_create'){f.invites=[{id:I,expires_at:'2027-01-01T10:00:00Z'}];return {invite_id:I,token:'a'.repeat(64),expires_at:'2027-01-01T10:00:00Z'};}
    if(name==='gooddiner_staff_revoke'){if(p.p_invite)f.invites=[];else f.assignments=[];return true;}
    if(name==='gooddiner_staff_context')return {restaurant_id:f.assigned};
    if(name==='gooddiner_staff_invite_accept'){f.assigned=A;return {assignment_id:S,restaurant_id:A};}
    if(name==='gooddiner_staff_agenda')return {truncated:false,bookings:[{id:B,restaurant_id:f.foreign?B:A,booking_name:'Ospite sintetico',starts_at:'2026-12-22T18:00:00Z',party:2,status:'confirmed'}]};
    throw Error('unexpected RPC');
   };
   window.staffPanel=GoodDinerStaffPanel.mountStaffPanel(document.querySelector('#panel'),{rpc:staffRPC,session:()=>identity,mode:'owner',venueId:A,confirmAction:()=>true});
  });
  await page.getByText('Responsabile QA',{exact:true}).waitFor();
  await page.locator('input[name=staff-email]').fill('synthetic@example.invalid');await page.getByRole('button',{name:'Crea invito'}).click();
  await page.locator('[data-staff-invite-code]').waitFor();assert.equal(await page.locator('[data-staff-invite-code]').textContent(),'a'.repeat(64));
  await page.getByRole('button',{name:'Nascondi codice'}).click();assert.equal(await page.locator('[data-staff-invite-code]').count(),0);
  await page.getByRole('button',{name:'Annulla invito'}).click();await page.getByText('Nessun invito in attesa.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Revoca accesso'}).click();await page.getByText('Nessun responsabile assegnato.',{exact:true}).waitFor();
  await page.evaluate(()=>{staffPanel.dispose();identity={id:'staff-fixture',epoch:2};staffPanel=GoodDinerStaffPanel.mountStaffPanel(document.querySelector('#panel'),{rpc:staffRPC,session:()=>identity,mode:'staff'});});
  await page.getByText('Stato aggiornato.',{exact:true}).waitFor();
  await page.locator('input[name=staff-token]').fill('a'.repeat(64));await page.getByRole('button',{name:'Accetta invito'}).click();await page.getByText('Ospite sintetico',{exact:true}).waitFor();
  await page.evaluate(()=>{staffFixture.foreign=true;});await page.getByRole('button',{name:'Aggiorna',exact:true}).click();
  await page.getByText('Operazione non verificata.',{exact:false}).waitFor();assert.equal(await page.getByText('Ospite sintetico',{exact:true}).count(),0);
  await page.evaluate(()=>{staffPanel.dispose();identity={id:'other',epoch:3};});
  assert.equal(await page.locator('#panel').textContent(),'');
  assert.deepEqual(errors,[]);
  const calls=await page.evaluate(()=>staffFixture.calls);assert.ok(calls.filter(x=>x.name==='gooddiner_staff_agenda').every(x=>x.p.p_restaurant==='00000000-0000-4000-8000-000000000001'));
  console.log('PASS '+label+' real canvas decode/encode and optional photo controls; staff owner/accept/agenda/revoke UI with mock RPC, foreign receipt rejected');
  await context.close();
 }finally{await browser.close();}
}
(async()=>{await run(webkit,{...devices['iPhone 13'],viewport:{width:320,height:568}},'WebKit mobile 320px');await run(chromium,devices['Pixel 7'],'Chromium Android emulation');})().catch(e=>{console.error(e);process.exitCode=1;});
