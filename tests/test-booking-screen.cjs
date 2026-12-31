'use strict';
function run(source,qr,css){
 const app={innerHTML:'',classList:{toggle(){}}},toast={textContent:''},handlers={},nodes={},doc={getElementById:id=>id==='app'?app:id==='toast'?toast:app.innerHTML.includes('id="'+id+'"')?(nodes[id]??={value:'',innerHTML:'',handlers:{},addEventListener(n,f){this.handlers[n]=f},focus(){}}):null,addEventListener:(n,f)=>handlers[n]=f};
 const win={location:{search:'?gd_preview=customer',origin:'https://www.gooddiner.it'},GOODDINER_PUBLIC_CONFIG:{personalReviewsEnabled:true},GoodDinerAuthUX:{emailConfirmed:()=>true},scrollTo(){},confirm:()=>true};
 new Function('window','globalThis',qr)(win,win);new Function('window','document','setTimeout','clearTimeout',source)(win,doc,()=>0,()=>{});
 const click=(action,id)=>handlers.click({preventDefault(){},target:{closest:()=>({dataset:{action,id}})}});const passed=[],check=(v,m)=>{if(!v)throw Error(m);passed.push(m)};
 click('booking-open');const st=win.GD.state;check(app.innerHTML.includes('id="gd-favorites-only"'),'favorites filter available');click('booking-favorite','preview-venue-1');check(app.innerHTML.includes('Rimuovi preferito'),'favorite saved');st.bookingFavoritesOnly=true;win.GD.render();check(app.innerHTML.includes('Ristorante demo 2')&&!app.innerHTML.includes('Ristorante demo 3'),'favorites filter retains saved venue');
 const savedQuery = st.bookingQuery;
 st.bookingQuery = 'locale-inesistente-qa';
 win.GD.render();
 check(app.innerHTML.includes('Nessun preferito trovato') && app.innerHTML.includes('modifica i filtri'), 'unmatched search retains guidance for saved favorites');
 st.discoveryDirectoryUnavailable = true;
 win.GD.render();
 check(app.innerHTML.includes('Impossibile caricare tutti i locali') && !app.innerHTML.includes('Nessun preferito trovato'), 'directory failure takes precedence over an empty filtered list');
 st.discoveryDirectoryUnavailable = false;
 st.bookingQuery = savedQuery;
 win.GD.render();
 check(app.innerHTML.includes('Rimuovi preferito'), 'restored directory and cleared query reveal the still-saved favorite');
 click('booking-favorite','preview-venue-1');check(app.innerHTML.includes('Nessun preferito salvato'),'remove last favorite shows empty saved list');st.bookingFavoritesOnly=false;win.GD.render();const old={...st.bookings[0],id:'repeat-test',status:'completed',party:4,voucher_id:'old-voucher'};st.bookings.push(old);click('customer-booking-tab','history');check(app.innerHTML.includes('data-action="booking-repeat"'),'repeat eligible previous booking');click('booking-repeat',old.id);check(st.bookingDraft.party===4&&st.bookingDraft.voucher===''&&st.bookingSlots===null&&st.customerBookingTab==='discover','repeat uses fresh date and party without old voucher or slots');click('booking-back');st.bookingCatalogUnavailable=true;click('customer-booking-tab','history');check(!app.innerHTML.includes('data-action="booking-repeat"'),'repeat unavailable when catalog fails');st.bookingCatalogUnavailable=false;click('booking-back');check(app.innerHTML.includes('gd-booking-client'),'scoped customer booking');check(app.innerHTML.includes('id="gd-booking-search"'),'search retained');click('booking-select','preview-venue-1');check(app.innerHTML.includes('id="gd-booking-today"')&&app.innerHTML.includes('id="gd-booking-tomorrow"'),'quick calendar choices exposed');
 const quickForm=nodes['booking-create-form'];quickForm.elements={day:{value:new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())},party:{value:'2'},name:{value:'Cliente demo'},voucher:{value:''}};
 const oldDay=quickForm.elements.day.value;nodes['gd-booking-tomorrow'].handlers.click();
 check(win.GD.state.bookingDraft.day!==oldDay&&win.GD.state.bookingSlots===null&&app.innerHTML.includes('id="gd-booking-tomorrow" aria-pressed="true"'),'tomorrow shortcut resets availability without submitting');
 nodes['gd-booking-today'].handlers.click();check(win.GD.state.bookingDraft.day===oldDay&&win.GD.state.bookingSlots===null,'today shortcut returns to Rome calendar day');
 const form={id:'booking-create-form',elements:{day:{value:new Date(Date.now()+86400000).toISOString().slice(0,10)},party:{value:'8'},name:{value:'Cliente demo'},voucher:{value:''},slot:{value:''}}};
 handlers.submit({preventDefault(){},target:form,submitter:{value:'slots'}});
 check(app.innerHTML.includes('1/10 per assenza senza preavviso'),'ten point scale');check(!source.includes('1 stella su 5'),'old copy removed');check(/name="noShowConsent">/.test(app.innerHTML),'consent not prechecked');check(app.innerHTML.includes('Puoi prenotare anche senza selezionare la casella'),'optional explained');check(app.innerHTML.includes('Prenota ora'),'up to eight immediate');check(app.innerHTML.includes('gd-booking-checkout'),'summary retained');check(app.innerHTML.includes('gd-booking-ticket')&&app.innerHTML.includes('gd-ticket-facts')&&app.innerHTML.includes('gd-booking-stage-date')&&app.innerHTML.includes('gd-booking-stage-time')&&app.innerHTML.includes('gd-booking-stage-contact'),'booking stages and ticket visible');check(app.innerHTML.includes('Primo orario disponibile:'),'earliest available slot suggested');check(app.innerHTML.includes('id="gd-checkout-time" aria-live="polite">Scegli un orario')&&app.innerHTML.includes('Riepilogo'),'explicit unselected time in checkout');check(app.innerHTML.includes('role="group" aria-label="Scegli un orario"'),'accessible time choices');
 const originalSlots = st.bookingSlots;
 const repeatedHour = ['00', '01'].map(hour => ({
   starts_at: '2027-10-31T' + hour + ':30:00Z', label: 'Turno notte'
 }));
 st.bookingSlots = repeatedHour;
 win.GD.render();
 for (const [index, offset] of ['GMT+2', 'GMT+1'].entries()) {
   const label = 'Turno notte · 02:30 (' + offset + ')';
   check(app.innerHTML.includes('<span>' + label + '</span>'), 'repeated hour choice ' + offset);
   form.elements.slot.value = repeatedHour[index].starts_at;
   handlers.change({target:{name:'slot',form}});
   check(nodes['gd-checkout-time'].textContent === label, 'checkout matches repeated hour ' + offset);
 }
 st.bookingSlots = originalSlots;
 win.GD.render();
 form.elements.slot.value=win.GD.state.bookingSlots[0].starts_at;handlers.change({target:{name:'slot',form}});check(nodes['gd-checkout-time'].textContent===new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(form.elements.slot.value)),'selected slot reflected in summary');form.elements.slot.value='invalid';handlers.change({target:{name:'slot',form}});check(nodes['gd-checkout-time'].textContent==='Scegli un orario','invalid slot not shown as selected');check((app.innerHTML.match(/name="slot" required/g)||[]).length===4,'slot selection required');check(css.includes('.gd-booking-screen input[type=checkbox]{width:22px;height:22px;min-width:22px;min-height:22px;max-width:22px'),'checkbox dimension override');check(css.includes('safe-area-inset-bottom'),'safe-area');
 form.elements.party.value='9';handlers.change({target:{name:'party',form}});check(win.GD.state.bookingSlots===null&&!app.innerHTML.includes('gd-checkout-time')&&app.innerHTML.includes('Da 9 persone: richiesta soggetta alla conferma del locale.'),'party change clears time summary and explains group confirmation');form.elements.party.value='9';handlers.submit({preventDefault(){},target:form,submitter:{value:'slots'}});check(app.innerHTML.includes('Richiedi prenotazione'),'nine requires confirmation');nodes['booking-create-form'].elements=form.elements;click('booking-refresh-draft');check(st.bookingVenue?.id==='preview-venue-1'&&st.bookingDraft.party===9&&st.bookingSlots===null&&app.innerHTML.includes('Vedi disponibilità'),'preview draft refresh clears old availability and retains party');check(win.GD.client()===null,'no real writes in preview');
 click('booking-back');
 const catalogBefore=st.bookingCatalog,directoryBefore=st.discoveryDirectory;
 st.bookingCatalog=[{id:'rank1',name:'Trattoria del Lago',city:'Garda',address:'Via Roma'},{id:'rank2',name:'Caffè d’Angolo',city:'Affi',address:'Via Trattoria del Lago'},{id:'rank3',name:'Trattoria del Lago Vecchio',city:'Garda',address:'Via Lago'}];
 st.discoveryDirectory=[{id:'rank4',name:'Osteria della Torre',city:'Garda',address:'Via Roma'}];win.GD.render();
 const search=nodes['gd-booking-search'],results=nodes['gd-booking-results'];
 search.value='trattoria del lago';search.handlers.input();
 check(results.innerHTML.indexOf('Trattoria del Lago</h3>')<results.innerHTML.indexOf('Trattoria del Lago Vecchio</h3>')&&results.innerHTML.indexOf('Trattoria del Lago Vecchio</h3>')<results.innerHTML.indexOf('Caffè d’Angolo</h3>'),'exact name ranks above prefix and address match');
 search.value="CAFFE D-ANGOLO";search.handlers.input();check(results.innerHTML.includes('Caffè d’Angolo')&&!results.innerHTML.includes('Trattoria del Lago</h3>'),'search handles accents and punctuation');
 search.value='garda';search.handlers.input();nodes['gd-bookable-only'].checked=true;nodes['gd-bookable-only'].handlers.change();
 check(!results.innerHTML.includes('Osteria della Torre'),'bookable filter excludes directory-only venues');
 nodes['gd-favorites-only'].checked=true;nodes['gd-favorites-only'].handlers.change();nodes['gd-discovery-reset'].handlers.click();
 check(st.bookingQuery===''&&!st.bookingOnly&&!st.bookingFavoritesOnly&&search.value===''&&!nodes['gd-bookable-only'].checked&&!nodes['gd-favorites-only'].checked,'reset clears query and both filters');
 check(results.innerHTML.includes('Osteria della Torre')&&results.innerHTML.includes('Caffè d’Angolo'),'reset restores full results');
 st.bookingCatalog = [];
 const mapVenue = {id:'map-test', name:'Locale QA mappa', published:true};
 for (const [label, latitude, longitude, expected] of [
   ['hexadecimal latitude', '0x2d', 10, 0],
   ['binary longitude', 45, '0b1010', 0],
   ['zero meridian', '45.5', 0, 1],
   ['equator', 0, '1e1', 1],
   ['missing location', 0, 0, 0]
 ]) {
   st.discoveryDirectory = [{...mapVenue, latitude, longitude}];
   win.GD.render();
   nodes['gd-discovery-map-toggle'].handlers.click();
   check(results.innerHTML.includes(expected + ' di 1 risultati con posizione pubblica disponibile') &&
     results.innerHTML.includes(mapVenue.name + '</h3>'), 'map and venue list handle ' + label);
   nodes['gd-discovery-map-toggle'].handlers.click();
 }
 st.bookingCatalog=catalogBefore;st.discoveryDirectory=directoryBefore;win.GD.render();
 click('customer-booking-tab','history');
 const fixture={...old,status:'confirmed',arrived_at:null,voucher_id:null,discount_percent:null};
 const past={...fixture,id:'history-past-active',restaurant_name:'Servizio trascorso',starts_at:new Date(Date.now()-3600000).toISOString()};
 const future={...fixture,id:'history-future-active',restaurant_name:'Tavolo futuro',starts_at:new Date(Date.now()+3600000).toISOString()};
 st.bookings=[past,future,old];win.GD.render();
 check(app.innerHTML.includes('Prossime prenotazioni · 1')&&app.innerHTML.includes('In corso o da aggiornare · 1'),'future and elapsed active bookings separated');
 check(app.innerHTML.indexOf('booking-card-history-future-active')<app.innerHTML.indexOf('booking-card-history-past-active'),'future booking appears before elapsed booking');
 check(app.innerHTML.includes('Il tuo prossimo tavolo')&&app.innerHTML.includes('Entro 24 ore'),'future reminder remains available');
 st.bookings=[past,old];win.GD.render();
 check(!app.innerHTML.includes('Il tuo prossimo tavolo')&&app.innerHTML.includes('Nessuna prenotazione futura'),'elapsed booking not advertised as next table');
 check(past.status==='confirmed'&&app.innerHTML.includes('data-booking-state="confirmed"'),'server status preserved without automatic completion');
 check(app.innerHTML.includes('Prenotazioni passate')&&app.innerHTML.includes('booking-card-repeat-test'),'completed history remains visible');

 // The home editorial module only uses unique, published, already-loaded photos.
 click('pass');const beforeDirectory=st.discoveryDirectory,beforeUnavailable=st.discoveryDirectoryUnavailable;
 const photo='data:image/jpeg;base64,/9j/AAAA';
 st.discoveryDirectory=[
   {id:'photo-a',name:'Locale <A>',city:'Garda',published:true,photos:[photo]},
   {id:'photo-b',name:'Locale B',city:'Verona',published:true,photos:[photo]},
   {id:'photo-c',name:'Locale C',city:'Affi',published:true,photos:[photo]},
   {id:'photo-private',name:'NON PUBBLICATO',published:false,photos:[photo]},
   {id:'photo-unknown',name:'NON CONFERMATO',photos:[photo]},
   {id:'photo-duplicate',name:'DUPLICATO',published:true,photos:[photo]},
   {id:'photo-duplicate',name:'DUPLICATO 2',published:true,photos:[photo]}
 ];
 st.discoveryDirectoryUnavailable=false;win.GD.render();
 const home=()=>app.innerHTML.split('aria-label="Ristoranti da esplorare"')[1]?.split('</section>')[0]||'';
 check(!!home()&&(home().match(/class="gd-home-venue"/g)||[]).length===2,'home shows at most two available photos');
 check(app.innerHTML.indexOf('gd-home-discovery')<app.innerHTML.indexOf('gd-home-pass'),'editorial discovery above wallet when no QR active');
 check(app.innerHTML.includes('gd-home-bento')&&app.innerHTML.includes('gd-home-wallet-heading'),'new home composition retains visible wallet heading');
 check(home().includes('Locale &lt;A&gt;')&&!home().includes('Locale <A>'),'editorial names are escaped');
 check(!home().includes('Locale C')&&!home().includes('NON PUBBLICATO')&&!home().includes('NON CONFERMATO')&&!home().includes('DUPLICATO'),'editorial list does not invent or expose extra records');
 check(home().includes('data-action="venue-page-open"')&&home().includes('data-id="photo-a"'),'editorial opens existing venue action');
 st.discoveryDirectory=[{id:'p',name:'Private',published:false,photos:[photo]},{id:'u',name:'Unknown',photos:[photo]},{id:'d',name:'Duplicate',published:true,photos:[photo]},{id:'d',name:'Duplicate 2',published:true,photos:[photo]},{id:'n',name:'No photo',published:true}];win.GD.render();
 check(!home(),'no editorial module for private, unknown, duplicate or unillustrated records');
 st.discoveryDirectory=[{id:'photo-a',name:'Locale A',published:true,photos:[photo]}];st.discoveryDirectoryUnavailable=true;win.GD.render();
 check(!home(),'unavailable directory suppresses home editorial module');
 st.discoveryDirectory=beforeDirectory;st.discoveryDirectoryUnavailable=beforeUnavailable;win.GD.render();
 return passed;
}
module.exports=run;
if(require.main===module){const fs=require('node:fs'),path=require('node:path'),read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');for(const row of run(read('official.js'),read('qr-core.js'),read('design-v2.css')))console.log('PASS '+row);}
