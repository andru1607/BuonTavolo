'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const html=read('business.html');
const css=read('business.css');
const client=read('business.js');
const edge=read('supabase/functions/business-pilot-lead/index.ts');
const schema=read('database/gooddiner_business_pilot_leads.sql');
const conf=read('supabase/config.toml');
assert.match(html,/GoodDiner Business/);
assert.match(html,/<div class="business-price">Gratuito<\/div>/);
assert.doesNotMatch(html,/39 €/);
assert.match(html,/Gratuito durante il pilota/);
assert.match(html,/Non è ancora fissata la data di fine della fase gratuita/);
assert.match(html,/costo per coperto generato tramite GoodDiner/);
assert.match(html,/prima di qualsiasi attivazione a pagamento/);
assert.doesNotMatch(html,/sei mesi|futuri servizi Pro|Stripe|GOODDINER BASE/i);
assert.match(html,/nessun rinnovo a pagamento automatico/);
assert.match(html,/Non rappresenta clienti o visite effettivi/);
assert.match(html,/visita confermata, il consenso distinto del cliente e la maggiore età verificata prima della visita/);
assert.match(html,/consultazione delle valutazioni tra ristoranti è disattivata/);
assert.match(html,/Il lancio commerciale non è ancora aperto/);
assert.match(html,/href="\/\?gd_preview=merchant"/);
assert.match(html,/href="\/\?gd_preview=customer"/);
assert.doesNotMatch(html,/href="\/demo\.html"/);
assert.match(html,/Questa pagina non incassa denaro/);
assert.match(html,/id="lead-disabled"/);
assert.doesNotMatch(html,/<script[^>]+(?:gd-web-analytics|_vercel\/insights)/i,'Business optional analytics suspended until privacy assessment');
assert.match(html,/id="business-lead-form" class="stack" hidden/);
assert.match(html,/name="contactConsent"/);
assert.match(css,/@media\(max-width:430px\)/);
assert.match(client,/businessLeadIntakeEnabled===true/);
assert.match(client,/approvedPrivacy/);
assert.match(client,/captcha.take\(form,true\)/);
assert.match(edge,/verdict\?\.action!=='business-lead'/);
assert.match(edge,/GOODDINER_BUSINESS_INVITES_ENABLED/);
assert.match(client,/functions\/v1\/business-pilot-lead/);
assert.match(edge,/GOODDINER_CANONICAL_ORIGIN/);
assert.match(edge,/GOODDINER_LEAD_TURNSTILE_SECRET/);
assert.match(edge,/GOODDINER_LEAD_RATE_SALT/);
assert.match(edge,/https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/siteverify/);
assert.match(edge,/verdict\?\.success!==true/);
assert.match(edge,/verdict\?\.hostname!==new URL\(origin\)\.hostname/);
assert.match(edge,/SUPABASE_SECRET_KEYS/);
assert.match(edge,/GOODDINER_BUSINESS_PRIVACY_VERSION/);
assert.match(edge,/payload\?\.privacy_version!==privacyVersion/);
assert.match(edge,/\.rpc\('gooddiner_business_invite_receive'/);
assert.match(edge,/data==='rate_limited'/);
assert.match(edge,/data!=='received'/);
assert.doesNotMatch(edge,/\.insert\(/);
assert.match(schema,/revoke all on public\.business_pilot_leads from public,anon,authenticated/);
assert.match(schema,/alter table public\.business_pilot_leads enable row level security/);
assert.match(schema,/delete_after timestamptz not null default/);
assert.match(conf,/verify_jwt = false/);
assert.ok(!client.includes('SUPABASE_SECRET_KEYS'),'server key must not reach browser');
console.log('PASS: honest mobile sales page and fail-closed CAPTCHA-protected lead intake');

(async()=>{
 const vm=require('node:vm');
 for(const mode of ['valid','missing-adapter','missing-token','wrong-origin','wrong-privacy','wrong-version','missing-version','disabled','bad-email','bad-response','rate-limit','network-error','timeout','double-click']){
  let handler,requests=0,takes=0,resets=0,cleared=0,release,timeoutCallback;const message={textContent:''},privacy={href:''},button={disabled:false},attrs=new Map();
  const form={hidden:true,elements:{restaurant:{value:'Fixture locale'},city:{value:'QA'},email:{value:mode==='bad-email'?'foo@bar':'qa@example.invalid'},contactConsent:{checked:true}},querySelector:()=>button,addEventListener:(n,fn)=>{handler=fn},setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),reset(){cleared++}},disabled={hidden:false};
  const captcha=mode==='missing-adapter'?undefined:{mount(){},take(){takes++;return mode==='missing-token'?'':'fixture-token'},resetFor(){resets++}};
  const ctx={URL,AbortController,setTimeout:fn=>{timeoutCallback=fn;return 1},clearTimeout(){},location:{origin:mode==='wrong-origin'?'https://preview.example.invalid':'https://www.gooddiner.it'},window:{GOODDINER_PUBLIC_CONFIG:{businessLeadIntakeEnabled:mode!=='disabled',businessPrivacyUrl:mode==='wrong-privacy'?'https://www.gooddiner.it/other-privacy':'https://www.gooddiner.it/privacy-business.html',businessPrivacyVersion:mode==='wrong-version'?'old':mode==='missing-version'?undefined:'business-invite-v3',turnstileSiteKey:'fixture',supabaseUrl:'https://ixczkhmvbjszgmlqznlk.supabase.co',supabasePublishableKey:'sb_publishable_fixture'},GoodDinerCaptcha:captcha},document:{getElementById:id=>({'business-lead-form':form,'lead-disabled':disabled,'business-lead-message':message,'business-privacy-link':privacy})[id]},fetch:async(url,options)=>{
   requests++;assert.equal(options.credentials,'omit');assert.equal(JSON.parse(options.body).captcha_token,'fixture-token');assert.equal(JSON.parse(options.body).privacy_version,'business-invite-v3');
   if(mode==='network-error')throw Error('internal fixture details');
   if(mode==='timeout')return new Promise((resolve,reject)=>{options.signal.addEventListener('abort',()=>reject(Error('aborted')));timeoutCallback()});
   if(mode==='double-click')await new Promise(r=>{release=r});
   if(mode==='rate-limit')return {ok:false,status:429};
   return {ok:true,status:mode==='bad-response'?200:202,json:async()=>({status:'received'})};
  }};
  vm.runInNewContext(client,ctx);
  if(['missing-adapter','wrong-origin','wrong-privacy','wrong-version','missing-version','disabled'].includes(mode)){assert.equal(handler,undefined,mode);assert.equal(form.hidden,true,mode);continue;}
  const evt={preventDefault(){}};const pending=handler(evt);
  if(mode==='double-click'){await handler(evt);assert.equal(requests,1);release();}
  await pending;
  if(['missing-token','bad-email'].includes(mode)){assert.equal(requests,0,mode);continue;}
  assert.equal(requests,1,mode);assert.equal(resets,1,mode);assert.equal(button.disabled,false,mode);assert.equal(attrs.has('aria-busy'),false,mode);
  if(['valid','double-click'].includes(mode)){assert.equal(cleared,1,mode);assert.match(message.textContent,/Richiesta ricevuta/);}
  else {assert.equal(cleared,0,mode);assert.doesNotMatch(message.textContent,/Richiesta ricevuta|internal fixture details/);}
 }
 console.log('BUSINESS_CONTACT_SAFETY_PASS: disabled, missing challenge, bad origin/privacy, invalid email, duplicate submission, strict receipt, timeout and network failure');
})().catch(e=>{console.error(e);process.exitCode=1});

assert.match(client,/businessPrivacyVersion==='business-invite-v3'/);
assert.match(read('config.js'),/businessPrivacyVersion: ""/);
assert.match(read('config.js'),/businessLeadIntakeEnabled: false/);
assert.match(html,/Non è un’iscrizione a comunicazioni promozionali/);
