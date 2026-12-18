const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

// Exercise the real form handler with a local Auth adapter.
async function testRecovery() {
  const events = {};
  const app = {innerHTML: '', classList: {toggle() {}}};
  const toast = {};
  const user = {id: 'demo'};
  const recoveryEmails = [], resent=[];
  let fail = true;
  let lastInsert = null;
  let profileUpdateError = null;
  const query = {
    data: [], error: null,
    update() {
      return {eq: () => ({select: () => ({single: async () => ({error: profileUpdateError})})})};
    },
    select() { return this; }, eq() { return this; }, order() { return this; },
    limit() { return this; }, single() { return {data: {id: 'demo', nickname: 'Ospite'}}; },
    insert(payload) { lastInsert=payload; return Promise.resolve({error:null}); }
  };
  const context = {
    sdk: {createClient: () => ({
      auth: {
        onAuthStateChange(fn) { fn('PASSWORD_RECOVERY',{user}); },
        getUser: async () => ({data: {user}}),
        resetPasswordForEmail: async (email,options) => { recoveryEmails.push({email,redirectTo:options.redirectTo}); return {error:null}; },
        resend: async payload=>{resent.push(payload);return {error:null};},
        updateUser: async () => ({error: fail ? {message: 'Errore di prova'} : null})
      },
      from: () => query
    })},
    window: {scrollTo() {}, GOODDINER_PUBLIC_CONFIG: {supabaseUrl: 'https://ixczkhmvbjszgmlqznlk.supabase.co', supabasePublishableKey: 'sb_publishable_test'}},
    document: {getElementById: id => id === 'app' ? app : id === 'toast' ? toast : null,
      addEventListener: (name, handler) => { events[name] = handler; }},
    location: {origin:'https://example.test'}, URL, URLSearchParams,
    sessionStorage: {getItem: () => null}, setTimeout() {}, clearTimeout() {}
  };
  const js = fs.readFileSync(path.join(__dirname, '../official.js'), 'utf8');
  await vm.runInNewContext(js.replace(/import\('https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase[^']+'\)/, 'Promise.resolve(globalThis.sdk)'), context);
  const submit = () => events.submit({preventDefault() {}, target: {id: 'reset-form', elements: {password: {value: 'solo-prova-locale'},confirmPassword:{value:'solo-prova-locale'}}}});
  assert.match(app.innerHTML, /id="reset-form"/);
  await submit();
  assert.match(app.innerHTML, /id="reset-form"/);
  assert.equal(toast.textContent, 'Non è stato possibile completare l’operazione. Riprova più tardi.');
  fail = false;
  await submit();
  assert.doesNotMatch(app.innerHTML, /id="reset-form"/);
  assert.equal(context.window.GD.state.view, 'app');
  assert.equal(toast.textContent, 'Password aggiornata.');

  // Account upgrade: the anonymous guest can attach an email, then set a password
  // only once the email is confirmed. No live account or real data is created.
  const gd = context.window.GD;
  gd.state.user = null;
  gd.setView('forgot');
  const requestRecovery = () => events.submit({preventDefault() {}, target: {
    id:'forgot-form', elements:{email:{value:'cliente@example.test'}}
  }});
  await requestRecovery();
  assert.match(app.innerHTML, /data-action="forgot"/);
  assert.match(app.innerHTML, /data-action="signin"/);
  assert.doesNotMatch(app.innerHTML, /resend-confirm-form/);
  gd.setView('forgot');
  await requestRecovery();
  assert.deepEqual(recoveryEmails, [1,2].map(()=>({email:'cliente@example.test',redirectTo:'https://www.gooddiner.it/'})));
  gd.setView('confirm');
  assert.match(app.innerHTML, /resend-confirm-form/);
  const restaurant='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
  const origin='https://buontavolo.vercel.app', official='https://www.gooddiner.it';
  const resend=()=>events.submit({preventDefault(){},target:{id:'resend-confirm-form',elements:{email:{value:'cliente@example.test'}}}});
  for(const channel of ['flyer','social']){
    context.window.location={origin,search:'?gd_invite='+restaurant+'&gd_source='+channel};
    await resend();
    assert.equal(resent.at(-1).options.emailRedirectTo,official+'/?gd_invite='+restaurant+'&gd_source='+channel);
  }
  context.window.location={origin,search:'?gd_invite=invalid&gd_source=flyer'};
  await resend();
  assert.equal(resent.at(-1).options.emailRedirectTo,official+'/');
  context.window.location={origin,search:''};

  gd.state.profile = {id:'demo', nickname:'Ospite', customer_code:'GD-TEST'};
  gd.state.user = {id:'demo', is_anonymous:true};
  gd.state.view = 'app';
  gd.state.side = 'customer';
  gd.state.section = 'profile';
  gd.render();
  assert.match(app.innerHTML, /id="link-email-form"/);
  assert.doesNotMatch(app.innerHTML, /id="change-password-form"/);

  gd.state.user = {id:'demo', is_anonymous:false, email:'demo@example.test', email_confirmed_at:null};
  gd.render();
  assert.doesNotMatch(app.innerHTML, /id="change-password-form"/);
  assert.match(app.innerHTML, /Conferma l.indirizzo email/);

  gd.state.user.email_confirmed_at = '2026-11-21T12:00:00Z';
  gd.render();
  assert.match(app.innerHTML, /id="change-password-form"/);
  assert.match(app.innerHTML, /id="gd-confirm-password"/);
  let resetCalled = false;
  const setPassword=(password,confirmPassword)=>events.submit({
    preventDefault(){},
    target:{id:'change-password-form',elements:{password:{value:password},confirmPassword:{value:confirmPassword}},
      reset(){resetCalled=true;}}
  });
  await setPassword('password-abbastanza-lunga','diversa-password');
  assert.equal(toast.textContent,'Le password non coincidono.');
  assert.equal(resetCalled,false);
  await setPassword('password-abbastanza-lunga','password-abbastanza-lunga');
  assert.equal(toast.textContent,'Password salvata. Ora puoi accedere con email e password.');
  assert.equal(resetCalled,true);

  const saveNickname = value => events.submit({preventDefault() {}, target: {
    id:'profile-form', elements:{nickname:{value}}
  }});
  await saveNickname(' ab ');
  assert.match(toast.textContent, /tra 3 e 30/);
  profileUpdateError = {code:'23505', message:'duplicate key'};
  await saveNickname('Ospite');
  assert.match(toast.textContent, /già in uso/);
  profileUpdateError = {code:'PGRST116', message:'zero rows'};
  await saveNickname('Ospite');
  assert.match(toast.textContent, /Salvataggio del nickname non riuscito/);
  profileUpdateError = null;
  await saveNickname('Ospite');
  assert.equal(toast.textContent, 'Nickname salvato.');

  // Server-issued token must be readable and selectable without BarcodeDetector.
  gd.state.section = 'pass';
  gd.state.qr = {qr_token:'GD1:aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa', expires_at:new Date(Date.now()+90000).toISOString()};
  gd.render();
  assert.match(app.innerHTML, /id="qr-manual-token"/);
  assert.match(app.innerHTML, /GD1:aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa/);
  assert.match(app.innerHTML, /Mostra codice manuale/);
  // An expired capability must disappear from the rendered pass, including the fallback.
  gd.state.qr.expires_at=new Date(Date.now()-1000).toISOString();
  gd.render();
  assert.doesNotMatch(app.innerHTML,/id="qr-manual-token"/);

  // While refresh waits for Auth, both the QR and its manual fallback must disappear.
  gd.state.qr.expires_at = new Date(Date.now()+90000).toISOString();
  gd.render();
  const auth = gd.client().auth;
  const originalGetUser = auth.getUser;
  let finishRefresh;
  auth.getUser = () => new Promise(resolve => { finishRefresh = resolve; });
  const refreshing = events.click({preventDefault() {}, target: {
    closest: () => ({dataset: {action: 'retry'}})
  }});
  assert.equal(gd.state.qr, null);
  assert.doesNotMatch(app.innerHTML, /id="qr-manual-token"|GD1:aaaaaaaa/);
  finishRefresh({data:{user}});
  await refreshing;
  auth.getUser = originalGetUser;

  // Same account can act as a merchant and a customer. Never combine the
  // merchant's guests with this account's own DinerPass history or reviews.
  gd.state.qr=null;
  gd.state.user={id:'demo',is_anonymous:false,email:'me@example.test',email_confirmed_at:'2026-11-21T12:00:00Z'};
  gd.state.restaurants=[
    {id:'venue-own-visit',name:'Trattoria Esperienza',owner_id:'someone-else'},
    {id:'venue-managed',name:'Locale Gestito',owner_id:'demo',verified_at:'2026-11-20T12:00:00Z'}
  ];
  gd.state.visits=[
    {id:'visit-other',customer_id:'other-guest',restaurant_id:'venue-managed',guest_nickname:'Ospite Esterno',guest_code:'GD-OTHER',checked_in_at:'2026-11-20T10:00:00Z',status:'confirmed'},
    {id:'visit-self',customer_id:'demo',restaurant_id:'venue-own-visit',guest_nickname:'Ospite',checked_in_at:'2026-11-21T10:00:00Z',status:'confirmed'}
  ];
  gd.state.reviews=[
    {id:'review-other',customer_id:'other-guest',visit_id:'visit-other',comment:'RECENSIONE DI UN ALTRO OSPITE',rating:1,status:'published',created_at:'2026-11-20T11:00:00Z'},
    {id:'review-self',customer_id:'demo',visit_id:'visit-self',comment:'Commento della mia visita',rating:9,status:'published',created_at:'2026-11-21T11:00:00Z'}
  ];
  gd.state.vouchers=[
    {id:'voucher-other',customer_id:'other-guest',milestone:20,status:'pending'},
    {id:'voucher-self',customer_id:'demo',milestone:10,status:'pending'}
  ];
  gd.state.side='customer';gd.state.section='pass';gd.render();
  assert.match(app.innerHTML,/Trattoria Esperienza/);
  assert.doesNotMatch(app.innerHTML,/Locale Gestito/);
  gd.state.section='visits';gd.render();
  assert.match(app.innerHTML,/Trattoria Esperienza/);
  assert.doesNotMatch(app.innerHTML,/Locale Gestito/);
  gd.state.section='reviews';gd.render();
  assert.match(app.innerHTML,/Commento della mia visita/);
  assert.doesNotMatch(app.innerHTML,/RECENSIONE DI UN ALTRO OSPITE/);
  gd.state.view="customer-wallet";gd.render();
  assert.match(app.innerHTML,/Programma premi in aggiornamento/);
  assert.match(app.innerHTML,/Buono storico · traguardo 10<\/strong>/);
  assert.doesNotMatch(app.innerHTML,/Buono storico · traguardo 20<\/strong>/);
  assert.doesNotMatch(app.innerHTML,/Traguardo: \d+ recensioni positive|reward-claim-|reward-code|reward-cancel/);
  // Merchant register remains available to this verified operator.
  gd.state.view="app";
  gd.state.side='merchant';gd.state.section='visits';gd.render();
  assert.match(app.innerHTML,/Ospite Esterno/);

  // A customer can see the dispute status and submit via an accessible form,
  // without sharing other guests' reviews or re-submitting the same dispute.
  gd.state.side='customer';
  gd.state.section='reviews';
  gd.state.user={id:'demo',is_anonymous:false};
  gd.state.reviews=[
    {id:'customer-review',visit_id:'visit-self',customer_id:'demo',rating:9,comment:'Un fatto verificabile descrive la visita.',status:'published',created_at:'2026-11-21T10:00:00Z'},
    {id:'foreign-review',visit_id:'visit-other',customer_id:'other-guest',rating:1,comment:'Non dovrebbe apparire.',status:'published',created_at:'2026-11-20T10:00:00Z'}
  ];
  gd.state.disputes=[];
  gd.state.view='app';gd.render();
  assert.match(app.innerHTML,/data-action="dispute" data-id="customer-review"/);
  assert.doesNotMatch(app.innerHTML,/Non dovrebbe apparire/);
  gd.state.disputes=[{id:'d1',customer_id:'demo',review_id:'customer-review',status:'pending',created_at:'2026-11-21T12:00:00Z'}];
  gd.render();
  assert.match(app.innerHTML,/Contestazione in valutazione/);
  assert.doesNotMatch(app.innerHTML,/data-action="dispute" data-id="customer-review"/);
  gd.state.disputes[0].status='accepted';
  gd.render();
  assert.match(app.innerHTML,/Contestazione accolta/);
  assert.match(app.innerHTML,/<small>Positive \(8–10\)<\/small><strong>0<\/strong>/);
  gd.state.disputes=[];
  gd.state.disputeReview='customer-review';
  gd.setView('dispute-compose');
  assert.match(app.innerHTML,/id="dispute-form"/);
  assert.match(app.innerHTML,/Un fatto verificabile descrive la visita/);
  const sendReason=reason=>events.submit({preventDefault(){},target:{id:'dispute-form',elements:{reason:{value:reason}}}});
  await sendReason('breve');
  assert.equal(toast.textContent,'Il motivo deve essere compreso tra 10 e 1000 caratteri.');
  assert.equal(lastInsert,null);
  await sendReason('Segnalo un fatto verificabile: la ricostruzione non è corretta.');
  assert.equal(lastInsert.review_id,'customer-review');
  assert.equal(lastInsert.customer_id,'demo');
  assert.equal(gd.state.view,'app');
  assert.equal(toast.textContent,'Contestazione registrata: in attesa di valutazione.');




}
testRecovery().catch(err => { console.error(err.message.slice(0,160)); process.exitCode = 1; });
