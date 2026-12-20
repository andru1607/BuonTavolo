'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'..','studio','studio.js'),'utf8'),html=fs.readFileSync(path.join(__dirname,'..','studio','index.html'),'utf8');
assert.match(app,/const STUDIO_MFA_REQUIRED=false/);
assert.match(html,/id="studioMfa" class="login" hidden/);
assert.match(app,/STUDIO_MFA_REQUIRED&&!path.startsWith\('\/auth\/v1\/'\)&&studioClaims\(token\)\?\.aal!=='aal2'/);
assert.match(app,/if\(STUDIO_MFA_REQUIRED&&!await requireStudioMfa\(\)\)return;data=await loadDashboard\(\)/);
const start=app.indexOf('function studioClaims('),end=app.indexOf('async function openWorkspace()',start);
assert.ok(start>=0&&end>start);
const source=app.slice(start,end);
const jwt=(uid,aal)=>'e30.'+Buffer.from(JSON.stringify({sub:uid,aal})).toString('base64url')+'.fixture';
function setup(opts={}){
 const nodes=new Map();
 function node(){return {hidden:false,open:false,value:'',children:[],replaceChildren(){this.children=[]},append(...x){this.children.push(...x)},setAttribute(){},close(){this.open=false}}}
 const $=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 let token=jwt('a',opts.aal||'aal1'),sessionEpoch=0,mfaAttempt=null,opened=0,accepted=0;
 const calls=[];
 const ctx={atob,$,el:(tag,text)=>Object.assign(node(),{tag,text}),button:(text)=>Object.assign(node(),{text}),BASE:'https://example.invalid',KEY:'fixture',task:f=>f(),busy:false,ensureSession:async()=>{},
 fetch:async()=>({ok:true,json:async()=>({id:'a',email_confirmed_at:'2026-12-01',is_anonymous:false,factors:opts.noFactor?[]:[{id:'factor',factor_type:'totp',status:'verified'}]})}),
 api:async(p,b)=>{calls.push({p,b});if(p.endsWith('/challenge')){if(opts.swap){sessionEpoch++;token=jwt('b','aal1')}return{id:'challenge'}}if(opts.bad)throw Error('invalid code');return{access_token:jwt(opts.wrongUser?'b':'a',opts.badAal?'aal1':'aal2'),refresh_token:'fixture-refresh'}},
 acceptSession:r=>{token=r.access_token;accepted++},openWorkspace:async()=>{opened++},
 data:null,financeData:null,billingLab:null,emailDrafts:null,editionRows:null,editionEdit:null,editionJPEG:null,editionLoad:0,issued:null,decision:null};
 for(const [key,get,set] of [['token',()=>token,x=>token=x],['sessionEpoch',()=>sessionEpoch,x=>sessionEpoch=x],['mfaAttempt',()=>mfaAttempt,x=>mfaAttempt=x]])Object.defineProperty(ctx,key,{get,set});
 const api=Function('ctx','with(ctx){'+source+';return {requireStudioMfa,prepareStudioMfa,verifyStudioMfa,clearStudioMfa,studioClaims};}')(ctx);
 return {api,calls,opened:()=>opened,accepted:()=>accepted,panel:()=>$('studioMfa'),workspace:()=>$('workspace')};
}
(async()=>{
 const n=setup();assert.equal(await n.api.requireStudioMfa(),false);assert.equal(n.workspace().hidden,true);assert.equal(n.panel().hidden,false);
 await assert.rejects(n.api.verifyStudioMfa('factor','bad'),/sei cifre/);
 await assert.rejects(n.api.verifyStudioMfa('other','123456'),/non disponibile/);
 await n.api.verifyStudioMfa('factor','123456');assert.equal(n.accepted(),1);assert.equal(n.opened(),1);assert.equal(n.panel().hidden,true);assert.equal(n.calls.length,2);
 const ready=setup({aal:'aal2'});assert.equal(await ready.api.requireStudioMfa(),true);assert.equal(ready.calls.length,0);
 const none=setup({noFactor:true});assert.equal(await none.api.requireStudioMfa(),false);await assert.rejects(none.api.verifyStudioMfa('factor','123456'),/non disponibile/);
 const swapped=setup({swap:true});await swapped.api.requireStudioMfa();await swapped.api.verifyStudioMfa('factor','123456');assert.equal(swapped.calls.length,1);assert.equal(swapped.accepted(),0);
 for(const opts of [{badAal:true},{wrongUser:true}]){const x=setup(opts);await x.api.requireStudioMfa();await assert.rejects(x.api.verifyStudioMfa('factor','123456'),/MFA non valida/);assert.equal(x.opened(),0);}
 const bad=setup({bad:true});await bad.api.requireStudioMfa();await assert.rejects(bad.api.verifyStudioMfa('factor','123456'),/invalid code/);assert.equal(bad.accepted(),0);
 console.log('PASS Studio MFA controller: challenge, verified token, stale account, invalid code and missing factor');
})().catch(e=>{console.error(e);process.exitCode=1});

const config=fs.readFileSync(path.join(__dirname,'..','studio','auth-config.js'),'utf8');
assert.match(config,/turnstileSiteKey:\s*"0x4AAAAAAG5PEyHsyfL5Anu4"/,'founder-provided public site key only');
assert.match(html,/data-gd-captcha="login"/);
assert.ok(html.indexOf('src="/auth-config.js"')<html.indexOf('src="/turnstile.js"')&&html.indexOf('src="/turnstile.js"')<html.indexOf('src="/studio.js"'));
const studioCsp=JSON.parse(fs.readFileSync(path.join(__dirname,'..','studio','vercel.json'),'utf8')).headers[0].headers.find(x=>x.key==='Content-Security-Policy').value;
assert.match(studioCsp,/script-src 'self' https:\/\/challenges\.cloudflare\.com;/);
assert.match(studioCsp,/frame-src https:\/\/challenges\.cloudflare\.com;/);
const captchaStart=app.indexOf('function studioCaptchaPayload('),captchaEnd=app.indexOf('function reset()',captchaStart);
const payload=new Function('window',app.slice(captchaStart,captchaEnd)+';return studioCaptchaPayload;');
assert.deepEqual(payload({GOODDINER_PUBLIC_CONFIG:{turnstileSiteKey:''}})({}),{});
assert.throws(()=>payload({GOODDINER_PUBLIC_CONFIG:{turnstileSiteKey:'fixture'}})({}),/non disponibile/);
const fakeForm={id:'loginform'},w={GOODDINER_PUBLIC_CONFIG:{turnstileSiteKey:'fixture'},GoodDinerCaptcha:{enabled:()=>true,take:(f,required)=>{assert.equal(f,fakeForm);assert.equal(required,true);return 'fixture-token'}}};
assert.deepEqual(payload(w)(fakeForm),{gotrue_meta_security:{captcha_token:'fixture-token'}});
assert.throws(()=>payload({...w,GoodDinerCaptcha:{enabled:()=>true,take:()=>null}})(fakeForm),/Completa/);
assert.match(app,/grant_type=password[^\n]*\.\.\.protection/);
console.log('PASS: Studio CAPTCHA password-login contract and fail-closed readiness; no live activation');
