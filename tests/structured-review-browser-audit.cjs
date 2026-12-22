'use strict';
// Actual extracted review form and submit handler on browser DOM, fixture RPC only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium,webkit,devices}=require('playwright');
const source=fs.readFileSync(path.join(__dirname,'../official.js'),'utf8');
function slice(a,b){const x=source.indexOf(a),y=source.indexOf(b,x+1);assert.ok(x>=0&&y>x);return source.slice(x,y);}
const actual=slice('const guestReviewCriteria=','function voidForm()')+'\n'+slice('function venueReviewWithinWindow(','function previewVenueReviewForm()')+'\n'+slice('async function publishReview(','async function submitPrivacyRequest(')+'\n'+slice('const guestReasons=','const reputationSharingEnabled=');
const harness=String.raw`
let accountLoadGeneration=1,venue={id:'venue-a'},delay=false,release=null,refreshFail=false,notifications=[],calls=[],errorMode=false;
const original={id:'visit-a',restaurant_id:'venue-a',status:'confirmed',checked_in_at:new Date().toISOString(),guest_nickname:'Ospite QA'};
const state={side:'merchant',user:{id:'owner-a'},merchantLicense:{is_usable:true},reviewVisit:original.id,visits:[original],reviews:[],view:'review-compose',section:'visits'};
const structuredReviewsEnabled=true,personalReviewsEnabled=true;
const verifiedRestaurant=()=>venue, e=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),date=x=>String(x).slice(0,10),notice=x=>'<p>'+e(x)+'</p>',button=x=>'<button type="button">'+e(x)+'</button>';
const sb={rpc:async(name,payload)=>{calls.push({name,payload});if(delay){delay=false;await new Promise(r=>release=r);release=null;}return {error:errorMode?{message:'fixture denied'}:null};}};
const toast=x=>notifications.push(x);
const refresh=async()=>{accountLoadGeneration++;if(refreshFail)return false;const p=calls.at(-1)?.payload;if(p)state.reviews=[{visit_id:p.p_visit_id,courtesy_score:p.p_courtesy,punctuality_score:p.p_punctuality,behavior_score:p.p_behavior,rating:guestCriteriaAverage([p.p_courtesy,p.p_punctuality,p.p_behavior])}];return true;};
function mount(){document.querySelector('main').innerHTML=reviewForm();const f=document.querySelector('#review-form');if(f){f.addEventListener('change',ev=>reviewFeedback(ev.target));f.addEventListener('submit',async ev=>{ev.preventDefault();try{await publishReview(f);}catch(err){notifications.push(err.message);}});}}
function reset(){state.side='merchant';state.user={id:'owner-a'};venue={id:'venue-a'};state.merchantLicense={is_usable:true};state.reviewVisit=original.id;state.visits=[original];state.reviews=[];state.view='review-compose';state.section='visits';accountLoadGeneration++;notifications=[];calls=[];delay=false;release=null;refreshFail=false;errorMode=false;mount();}
window.reviewQA={state,mount,reset,calls:()=>calls,notices:()=>notifications,delay:()=>delay=true,pending:()=>!!release,release:()=>release(),switchVenue:()=>{venue={id:'venue-b'};accountLoadGeneration++;},failRefresh:()=>refreshFail=true,failRPC:()=>errorMode=true,submit:()=>publishReview(document.querySelector('#review-form')),details:()=>guestCriteriaDetails(state.reviews[0]||{})};
mount();
`;
(async()=>{
 for(const [label,engine,device] of [['WebKit 320px',webkit,{...devices['iPhone 13'],viewport:{width:320,height:568},screen:{width:320,height:568}}],['Android Chromium',chromium,devices['Pixel 7']]]){
  const browser=await engine.launch({headless:true});
  try{
   const ctx=await browser.newContext({...device,serviceWorkers:'block'});await ctx.route('**/*',r=>r.abort());
   const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.setContent('<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main class="page"></main></body></html>');
   for(const name of ['official.css','design-v2.css'])await page.addStyleTag({content:fs.readFileSync(path.join(__dirname,'../'+name),'utf8')});
   await page.addScriptTag({content:actual+'\n'+harness});
   const form=page.locator('#review-form'),submit=form.getByRole('button',{name:'Salva valutazione della visita'}),comment=form.locator('select[name=comment]');
   assert.equal(await form.locator('fieldset').count(),3);assert.equal(await form.locator('input[type=radio]').count(),30);
   const fields=[['courtesy',8],['punctuality',9],['behavior',7]];
   const fill=async(missing='')=>{for(const [key,v] of fields)if(key!==missing)await form.locator('input[name="'+key+'"][value="'+v+'"]').locator('..').click();await comment.selectOption({label:'Interazione rispettosa'});};
   for(const [key] of fields){
    await page.evaluate(()=>window.reviewQA.reset());await fill(key);await submit.click();
    assert.equal(await page.evaluate(()=>document.querySelector('#review-form').checkValidity()),false);
    assert.equal(await page.evaluate(()=>window.reviewQA.calls().length),0);
    // Direct handler call also refuses invalid form even if browser validation is bypassed.
    assert.equal(await page.evaluate(async()=>{try{await window.reviewQA.submit();return false;}catch(e){return e.message.includes('Completa tutti');}}),true);
   }
   await page.evaluate(()=>window.reviewQA.reset());await fill();
   assert.match(await form.locator('#gd-review-selected').innerText(),/Voto complessivo: 8\/10/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),true);
   await submit.click();await page.waitForFunction(()=>window.reviewQA.state.reviews.length===1);
   const record=await page.evaluate(()=>window.reviewQA.calls());
   assert.deepEqual(record,[{name:'publish_guest_review_criteria',payload:{p_visit_id:'visit-a',p_courtesy:8,p_punctuality:9,p_behavior:7,p_comment:'Interazione rispettosa'}}]);
   assert.match(await page.evaluate(()=>window.reviewQA.details()),/8\/10/);
   await page.evaluate(()=>{window.reviewQA.state.reviewVisit='visit-a';window.reviewQA.mount();});
   assert.equal(await form.count(),0,'already reviewed form unavailable');
   await page.evaluate(()=>window.reviewQA.reset());await fill();await page.evaluate(()=>window.reviewQA.failRPC());await submit.click();
   await page.waitForFunction(()=>window.reviewQA.notices().some(x=>x.includes('Recensione non salvata')));
   assert.equal(await page.evaluate(()=>window.reviewQA.state.reviews.length),0);
   await page.evaluate(()=>window.reviewQA.reset());await fill();await page.evaluate(()=>window.reviewQA.failRefresh());await submit.click();
   await page.waitForFunction(()=>window.reviewQA.notices().some(x=>x.includes('senza reinviarla')));
   assert.equal(await page.evaluate(()=>window.reviewQA.calls().length),1);
   await page.evaluate(()=>window.reviewQA.reset());await fill();await page.evaluate(()=>window.reviewQA.delay());await submit.click();
   await page.waitForFunction(()=>window.reviewQA.pending());
   await page.evaluate(()=>{window.reviewQA.switchVenue();window.reviewQA.release();});
   await page.waitForFunction(()=>!window.reviewQA.pending());
   assert.equal(await page.evaluate(()=>window.reviewQA.notices().length),0,'stale response cannot display confirmation');
   await page.evaluate(()=>{window.reviewQA.state.reviewVisit='visit-a';window.reviewQA.mount();});assert.equal(await form.count(),0,'other venue form unavailable');
   await page.evaluate(()=>{window.reviewQA.reset();window.reviewQA.state.side='customer';window.reviewQA.mount();});assert.equal(await form.count(),0,'customer cannot mount merchant review');
   assert.deepEqual(errors,[]);
   console.log('STRUCTURED_REVIEW_BROWSER_PASS '+label+' actual form/handler, each missing criterion, exact RPC payload, mean, duplicate, error, refresh failure, stale venue and role; synthetic RPC only');
   await ctx.close();
  }finally{await browser.close();}
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
