'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const sql=read('database/candidates/gooddiner_review_reward_transition_2026_12_14.sql'),cfg=read('config.js'),app=read('official.js'),exp=read('client-export.js');
assert.match(cfg,/rewardsEnabled:\s*false/);
assert.match(cfg,/personalReviewsEnabled:\s*true/);
assert.match(cfg,/reputationSharingEnabled:\s*false/);
assert.match(cfg,/bookingReputationEnabled:\s*false/);
assert.match(sql,/LEGACY_VOUCHERS_REQUIRE_TRANSITION/);
assert.match(sql,/PERSONAL_REVIEW_GATE_CHANGED/);
assert.equal((sql.match(/SCHEMA_DRIFT_/g)||[]).length,6);
assert.match(sql,/set rewards_enabled=false where singleton/);
assert.doesNotMatch(sql,/set personal_reviews_enabled\s*=/);
const progress=sql.split('CREATE OR REPLACE FUNCTION gd_private.dinerpass_progress')[1].split('CREATE OR REPLACE FUNCTION public.gooddiner_venue_reviews')[0];
assert.match(progress,/count\(distinct v.restaurant_id\)/);
assert.match(progress,/v.status='confirmed'/);
assert.doesNotMatch(progress,/public.reviews/);
assert.match(sql,/checked_in_at>=now\(\)-interval '30 days' and checked_in_at<=now\(\)/);
assert.match(app,/if\(!rewardsEnabled&&action!=='offer_get'\)throw Error/);
assert.match(exp,/onAuthStateChange/);
assert.match(exp,/finally \{ subscription.unsubscribe\(\); \}/);
console.log('PASS: structural compliance candidate checks; not PostgreSQL or browser execution');

// Execute the actual pure helper extracted from the controller, not a duplicate implementation.
const match=app.match(/function venueReviewWithinWindow\(v,now=Date\.now\(\)\)\{[^\n]+\}/);
assert.ok(match,'review window helper present');
const eligible=Function(match[0]+';return venueReviewWithinWindow;')();
const now=Date.parse('2026-12-14T12:00:00Z'),day=86400000;
const visit=(delta,status='confirmed')=>({status,checked_in_at:new Date(now+delta).toISOString()});
assert.equal(eligible(visit(0),now),true);
assert.equal(eligible(visit(-30*day),now),true);
assert.equal(eligible(visit(-30*day-1),now),false);
assert.equal(eligible(visit(1),now),false);
assert.equal(eligible(visit(-day,'void'),now),false);
assert.equal(eligible({status:'confirmed',checked_in_at:'invalid'},now),false);
assert.equal(eligible(null,now),false);
assert.match(app,/if\(!demo&&!venueReviewWithinWindow\(v\)\)/);
assert.match(app,/v\.id===el\.dataset\.id&&venueReviewWithinWindow\(v\)/);
assert.match(app,/v\.id===state\.previewVenueReviewVisit&&venueReviewWithinWindow\(v\)/);
assert.match(app,/Termine recensione scaduto/);
console.log('PASS: 7 temporal boundaries and 4 UI wiring checks');

assert.match(cfg,/structuredReviewsEnabled:\s*false/);
assert.match(sql,/rating=\(courtesy_score\+punctuality_score\+behavior_score\+1\)\/3/);
assert.match(sql,/REVOKE EXECUTE ON FUNCTION public.publish_guest_review\(uuid,integer,text\) FROM PUBLIC,anon,authenticated/);
assert.match(sql,/AND v.checked_in_at>=now\(\)-interval '30 days'/);
assert.match(sql,/blind_until is null or blind_until<=now\(\)/);
assert.match(sql,/v.checked_in_at\+interval '31 days'/);
assert.match(sql,/blind_until=stamp\+interval '31 days'/);
assert.doesNotMatch(sql,/insert into gd_private.review_reward_carry/i);
const scoreMatch=app.match(/function guestCriteriaValues\(values\)\{[^\n]+\}/);
assert.ok(scoreMatch);
const mean=Function(scoreMatch[0]+';return guestCriteriaValues;')();
for(let a=1;a<=10;a++)for(let b=1;b<=10;b++)for(let c=1;c<=10;c++)assert.equal(mean([a,b,c]),Math.floor((a+b+c+1)/3));
for(const invalid of [[0,8,7],[11,8,7],[8,8],[8,8,8,8],[8,NaN,7],[1.5,8,7],['8',9,7]])assert.equal(mean(invalid),null);
assert.match(app,/guestReasons\.includes\(comment\)/);
assert.match(app,/g!==accountLoadGeneration\|\|state.disputeReview!==review.id/);
assert.match(exp,/structuredReviewsEnabled===true\?',courtesy_score,punctuality_score,behavior_score'/);
const mfa=read('database/candidates/gooddiner_operator_mfa_2026_12_14.sql');
assert.equal((mfa.match(/MFA_OPERATORE_RICHIESTA/g)||[]).length,12);
assert.equal((mfa.match(/SCHEMA_DRIFT_/g)||[]).length,12);
assert.equal((mfa.match(/coalesce\(auth.jwt\(\)->>'aal',''\) <> 'aal2'/g)||[]).length,12);
assert.match(mfa,/operator_list','operator_resolve'\) then[\s\S]*?MFA_OPERATORE_RICHIESTA/);
console.log('PASS: 1000 score combinations, 7 invalid inputs, structural review/MFA safeguards; no live migration');

// Exercise the controller's actual submit functions with local test doubles.
async function reviewActions(){
 const extract=name=>{const line=app.split('\n').find(l=>l.trim().startsWith('async function '+name+'('));assert.ok(line,name);return line.trim();};
 const code=scoreMatch[0]+';'+extract('publishReview')+';'+extract('createDispute')+';return {publishReview,createDispute};';
 const setup=(structured=true)=>{
  const state={side:'merchant',user:{id:'merchant-a'},merchantLicense:{is_usable:true},reviewVisit:'visit-a',disputeReview:'review-a',visits:[{id:'visit-a',restaurant_id:'venue-a',status:'confirmed'}],reviews:[]};
  const calls=[],toasts=[];let generation=0,venue='venue-a',refreshes=0,switchDuring=false;
  const sb={async rpc(name,payload){calls.push({name,payload});if(switchDuring)generation++;return {error:null};},from(table){return {async insert(payload){calls.push({name:table,payload});if(switchDuring)generation++;return {error:null};}}}};
  const deps={state,sb,personalReviewsEnabled:true,structuredReviewsEnabled:structured,guestReasons:['Arrivo puntuale'],verifiedRestaurant:()=>({id:venue}),ownReviews:()=>[{id:'review-a',status:'published'}],ownDisputes:()=>state.disputes||[],refresh:async()=>{refreshes++;generation++;},toast:m=>toasts.push(m)};
  Object.defineProperty(deps,'accountLoadGeneration',{get:()=>generation});
  const actions=Function('deps','with(deps){'+code+'}')(deps);
  return {state,actions,calls,toasts,refreshes:()=>refreshes,switchDuring:()=>switchDuring=true,venue:id=>venue=id};
 };
 const form={elements:{criterion0:{value:'8'},criterion1:{value:'9'},criterion2:{value:'7'},comment:{value:'Arrivo puntuale'}}};
 const ok=setup();await ok.actions.publishReview(form);assert.equal(ok.calls[0].name,'publish_guest_review_criteria');assert.equal(ok.calls[0].payload.p_behavior,7);assert.equal(ok.state.reviewVisit,null);assert.equal(ok.refreshes(),1);
 const invalid=setup();await assert.rejects(invalid.actions.publishReview({elements:{...form.elements,criterion0:{value:'11'}}}),/Completa tutti/);assert.equal(invalid.calls.length,0);
 const forbidden=setup();forbidden.venue('venue-b');await assert.rejects(forbidden.actions.publishReview(form),/Visita non disponibile/);assert.equal(forbidden.calls.length,0);
 const stale=setup();stale.switchDuring();await stale.actions.publishReview(form);assert.equal(stale.state.reviewVisit,'visit-a');assert.equal(stale.refreshes(),0);assert.equal(stale.toasts.length,0);
 const dispute=setup();dispute.state.side='customer';dispute.state.user={id:'customer-a'};await dispute.actions.createDispute({elements:{reason:{value:'Contesto il fatto indicato nella recensione.'}}});assert.equal(dispute.calls[0].payload.customer_id,'customer-a');assert.equal(dispute.state.disputeReview,null);
 const dupe=setup();dupe.state.side='customer';dupe.state.disputes=[{review_id:'review-a'}];await assert.rejects(dupe.actions.createDispute({elements:{reason:{value:'Contesto il fatto indicato nella recensione.'}}}),/già contestata/);assert.equal(dupe.calls.length,0);
 const ds=setup();ds.state.side='customer';ds.state.user={id:'customer-a'};ds.switchDuring();await ds.actions.createDispute({elements:{reason:{value:'Contesto il fatto indicato nella recensione.'}}});assert.equal(ds.state.disputeReview,'review-a');assert.equal(ds.refreshes(),0);assert.equal(ds.toasts.length,0);
 console.log('PASS: 7 isolated review and dispute action scenarios');
}
reviewActions().catch(error=>{console.error(error);process.exitCode=1;});
