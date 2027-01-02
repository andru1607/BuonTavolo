'use strict';
const fs=require('node:fs'),path=require('node:path');
function run(source){
 const passed=[],check=(v,m)=>{if(!v)throw Error(m);passed.push(m)};
 const i=source.indexOf('  const discoverySearchText='),j=source.indexOf('  function mountBookingSearch(',i);
 if(i<0||j<=i)throw Error('Missing discovery renderer');
 const state={bookingCatalog:[],discoveryDirectory:[],bookingCatalogUnavailable:false,discoveryDirectoryUnavailable:false,bookingOnly:false};
 const esc=x=>String(x??'').replace(/[<>&"']/g,'_');
 const foldSearch=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('it-IT').trim();
 const button=(label,action,cls,attrs)=>'<button data-action="'+action+'" '+attrs+'>'+label+'</button>';
 const helpers=new Function('state','e','foldSearch','button','notice','empty','svg','rewardsEnabled','venueImages',source.slice(i,j)+'return {bookingCatalogRows,discoveryMapPoints,discoveryResults,discoveryCities,discoveryPublicIndex,discoveryCoverFromPage};')(state,esc,foldSearch,button,x=>x,(a,b)=>a+' '+b,()=>'',false,x=>Array.isArray(x?.photos)?x.photos.filter(p=>typeof p==='string'&&p.startsWith('data:image/jpeg;base64,/9j/')):[]);const render=helpers.bookingCatalogRows;
 const a={id:'a',name:'Trattoría A',city:'Garda',booking_available:true},b={id:'b',name:'Locale B',city:'Verona',booking_available:true};
 state.discoveryDirectory=[{...a,name:'Locale QA 10'},{...b,name:'Locale QA 2'}];
 check(helpers.discoveryResults('Locale QA').map(row=>row.id).join(',')==='b,a',
   'equally relevant numbered venue names follow natural order');
 const homonyms=[{...a,name:'Locale QA',city:'Verona'},{...b,name:'Locale QA',city:'Affi'}];
 for (const pair of [homonyms,[...homonyms].reverse()]) {
   state.discoveryDirectory=pair;
   check(helpers.discoveryResults('Locale QA').map(row=>row.city).join(',')==='Affi,Verona',
     'equally ranked homonyms sort by city regardless of directory order');
 }
 state.discoveryDirectory=[a,b];state.bookingCatalog=[a];
 let html=render('');
 check(html.includes('Trattoría A')&&html.includes('Locale B'),'both public directory cards visible');
 for (const venue of [a,b]) {
   check(html.includes('aria-label="Cerca su Maps: '+venue.name+' (si apre in una nuova scheda)"'),
     'Maps link identifies its venue and new tab: '+venue.id);
 }
 for (const venue of [a,b]) {
   check(html.includes('data-id="'+venue.id+'" aria-label="Scopri il locale: '+venue.name+'"'),
     'public card button identifies the venue: '+venue.id);
 }
 check(html.includes('data-id="a" aria-label="Prenota: '+a.name+'"') &&
   !html.includes('aria-label="Prenota: '+b.name+'"'),'booking label identifies only the bookable venue');
 check((html.match(/data-action="booking-select"/g)||[]).length===1,'only confirmed catalog result offers booking');
 check(html.includes('Prenotazioni online non disponibili'),'unlisted directory result is not bookable');
 state.bookingCatalog=[a,a];
 state.discoveryDirectory=[b];
 check(!helpers.discoveryResults('').find(row=>row.id===a.id).public_card,
   'duplicate catalog rows cannot create a public profile');
 state.bookingCatalog=[a];
 state.discoveryDirectory=[a,b];
 state.discoveryDirectoryUnavailable=true;
 const unavailable=render('Locale QA inesistente');
 check(unavailable.includes('Ricerca non disponibile') && unavailable.includes('Premi Aggiorna per riprovare.') && !unavailable.includes('Prova un altro nome'),
   'directory outage offers retry instead of suggesting a different search');
 state.discoveryDirectoryUnavailable=false;
 state.bookingOnly=true;html=render('');check(html.includes('Trattoría A')&&!html.includes('Locale B'),'bookable filter uses catalog membership');
 check(render('Locale B').includes('Azzera filtri'),'bookable-only empty search points to the reset control');
 state.bookingOnly=false;
 state.bookingCity='garda';
 check(render('Locale B').includes('Azzera filtri'),'city-filtered empty search points to the reset control');
 state.bookingCity='';
 html=render('trattoria');check(html.includes('Trattoría A')&&!html.includes('Locale B'),'accent-insensitive name matching preserved');
 html=render('Verona');check(html.includes('Locale B')&&!html.includes('data-action="booking-select"'),'city filter preserves availability');
 state.bookingCatalogUnavailable=true;html=render('');check(!html.includes('data-action="booking-select"')&&html.includes('Disponibilità da verificare'),'failed catalog does not expose stale booking CTA');
 check(html.includes('Risultati parziali. Premi Aggiorna per riprovare.'),'catalog outage labels surviving results as partial');
 check(html.includes('data-action="venue-page-open"'),'public venue pages remain accessible during outage');
 state.bookingOnly=true;check(render('').includes('Impossibile caricare'),'bookable-only outage displays retry guidance');
 check(render('').includes('Disattiva «Solo prenotabili online»'),'catalog outage offers public results behind the active booking filter');
 check(!render('Locale QA inesistente').includes('Disattiva «Solo prenotabili online»'),'no recovery suggestion when query excludes all public venues');
 state.bookingCity='affi';
 check(!render('').includes('Disattiva «Solo prenotabili online»'),'no recovery suggestion when city excludes public venues');
 state.bookingCity='';
 state.bookingFavoritesOnly=true;
 check(!render('').includes('Disattiva «Solo prenotabili online»'),'no recovery suggestion when no public favorite matches');
 state.bookingFavoritesOnly=false;
 state.discoveryDirectory=[];
 check(!render('').includes('Disattiva «Solo prenotabili online»'),'no directory venues means no suggestion to reveal them');
 state.discoveryDirectory=[a,b];
 state.bookingOnly=false;state.bookingCatalogUnavailable=false;state.bookingCatalog=[{id:'c',name:'Locale C',city:'Affi'}];html=render('Affi');check(html.includes('data-action="booking-select"')&&!html.includes('data-action="venue-page-open"'),'catalog-only venue can be booked without fabricated public card');
 state.discoveryDirectoryUnavailable=true;
 check(render('Affi').includes('Risultati parziali.'),'directory outage labels catalog results as partial');
 state.discoveryDirectoryUnavailable=false;
 check(!render('Affi').includes('Risultati parziali.'),'successful reload clears partial results warning');
 state.bookingCatalog=[null,{id:'',name:'Invalid'},a];state.discoveryDirectory=[null,{},b];html=render('');check(html.includes('Trattoría A')&&html.includes('Locale B')&&!html.includes('Invalid'),'malformed catalog rows do not break discovery');
 state.bookingCatalogUnavailable=false;state.bookingCatalog=[{...a,latitude:44,longitude:10}];state.discoveryDirectory=[{...a,latitude:45.5,longitude:10.7},{...b,latitude:'',longitude:11}];state.bookingCity='garda';html=render('');check(html.includes('Trattoría A')&&!html.includes('Locale B'),'city selector combines with discovery filters');check(helpers.discoveryCities().length===2,'city choices derived from loaded results');
 state.bookingCity='';
 state.discoveryDirectory=[{...a,address:'Via Esempio QA'},b];
 for (const address of [null,'   ']) {
   state.bookingCatalog=[{...a,address}];
   check(helpers.discoveryResults('Via Esempio QA').some(row=>row.id===a.id && row.booking_available),
     'public street remains searchable when catalog address is missing: '+JSON.stringify(address));
 }
 state.bookingCatalog=[{...a,address:'Via Nuova QA'}];
 check(!helpers.discoveryResults('Via Esempio QA').length && helpers.discoveryResults('Via Nuova QA').length===1,
   'nonempty catalog address takes precedence');
 state.discoveryDirectory=[{...a,city:'Comune precedente'},b];
 state.bookingCity='comune precedente';
 for (const city of [null,'   ']) {
   state.bookingCatalog=[{...a,city}];
   check(helpers.discoveryCities().some(([key])=>key===state.bookingCity) &&
     helpers.discoveryResults('').some(row=>row.id===a.id && row.booking_available),
     'missing catalog city retains the public city and booking action: '+JSON.stringify(city));
 }
 state.bookingCatalog=[{...a,city:'  Città Nuova  '}];
 check(!helpers.discoveryCities().some(([key])=>key==='comune precedente'),'city filter excludes a superseded directory city');
 state.bookingCity='citta nuova';
 check(helpers.discoveryCities().some(([key])=>key===state.bookingCity)&&helpers.discoveryResults('').some(row=>row.id===a.id),'normalized catalog city has a matching result');
 state.bookingCatalogUnavailable=true;
 check(helpers.discoveryCities().some(([key])=>key==='comune precedente'),'directory city returns when catalog is unavailable');
 state.bookingCatalogUnavailable=false;state.bookingCity='garda';
 state.bookingCatalog=[{...a,latitude:44,longitude:10}];state.discoveryDirectory=[{...a,latitude:45.5,longitude:10.7},{...b,latitude:'',longitude:11}];
 state.discoveryMapOpen=true;html=render('');check(html.includes('1 di 1')&&html.includes('gd-discovery-map-canvas')&&html.includes('Cerca su Maps'),'general map uses public location and independent external search');
 state.discoveryDirectory=[];
 const catalogOnlyMap=render('');
 check(catalogOnlyMap.includes('Nessuna posizione pubblica') && !catalogOnlyMap.includes('Cerca su Maps'),
   'empty map does not direct users to a missing Maps link');
 state.discoveryDirectory=[{...a,latitude:45.5,longitude:10.7},{...b,latitude:'',longitude:11}];
 check(helpers.discoveryMapPoints(helpers.discoveryResults(''))[0].latitude===45.5,'catalog coordinates cannot override public location');
 state.bookingCity='';state.discoveryDirectory=[{...a,latitude:45.5,longitude:10.7,published:false},{...b,latitude:0,longitude:0}];html=render('');check(!html.includes('gd-discovery-map-canvas')&&html.includes('Nessuna posizione pubblica'),'unpublished and invalid coordinates never produce map pins');
 state.discoveryDirectory=[{...a,latitude:45,longitude:10},{...a,latitude:46,longitude:11}];check(helpers.discoveryMapPoints(helpers.discoveryResults('')).length===0,'ambiguous duplicate locations excluded');
 check(helpers.discoveryPublicIndex(state.discoveryDirectory).size===0,'duplicate public IDs excluded from cover lookup');const photo='data:image/jpeg;base64,/9j/AAAA';
 check(helpers.discoveryCoverFromPage({id:'a',published:true,photos:[photo]},'a')===photo,'read-only published detail returns authentic cover');
 check(helpers.discoveryCoverFromPage({id:'b',published:true,photos:[photo]},'a')===''&&helpers.discoveryCoverFromPage({id:'a',published:false,photos:[photo]},'a')===''&&helpers.discoveryCoverFromPage({id:'a',photos:[photo]},'a')==='','wrong, unpublished and unknown details cannot supply cover');
 state.discoveryDirectory=[a];state.bookingCatalog=[a];check(render('').includes('data-gd-cover=')&&render('').includes('GoodDiner'),'directory without photos has bounded lazy cover placeholder');
 state.discoveryMapOpen=false;state.bookingCatalog=[];state.discoveryDirectory=[{...a,published:false},{...b},{...b,name:'Duplicate B'}];check(helpers.discoveryResults('').length===0&&helpers.discoveryCities().length===0,'hidden and ambiguous public entries omitted from search and city filters');
 state.bookingCatalog=[a];check(helpers.discoveryResults('').length===1&&!helpers.discoveryResults('')[0].public_card&&helpers.discoveryResults('')[0].booking_available,'independently bookable venue keeps booking action but not unpublished public card');
 state.bookingCatalog=[];state.discoveryDirectory=[];state.discoveryDirectoryUnavailable=true;check(render('').includes('Ricerca non disponibile'),'directory failure distinguished from empty results');
 state.discoveryDirectoryUnavailable=false;check(render('').includes('Nessun ristorante trovato'),'successful empty search remains distinct');
 const start=source.indexOf("if(name==='booking-select'){if(state.side!=='customer'"),end=source.indexOf("if(name==='booking-no_show'",start);
 if(start<0||end<=start)throw Error('Missing guarded selection');
 const events=[],clickState={side:'customer',user:{id:'u'},bookingCatalog:[a],bookingCatalogUnavailable:true,bookingVenue:null,bookingSlots:['old'],bookingDraft:{party:2}};
 const validation=source.slice(source.indexOf('  function validDiscoveryRows('),source.indexOf('  function bookingCatalogRows('));
 const select=new Function('state','el','toast','render','window',validation+'const name="booking-select";'+source.slice(start,end));
 const click=id=>select(clickState,{dataset:{id}},m=>events.push(m),()=>events.push('render'),{scrollTo(){}});
 click('a');check(clickState.bookingVenue===null&&events.length===1&&events[0].includes('Disponibilità non verificata'),'stale catalog click rejected');
 clickState.bookingCatalogUnavailable=false;click('b');check(clickState.bookingVenue===null&&events.length===2,'directory-only booking click rejected');
 click('a');check(clickState.bookingVenue===a&&clickState.bookingSlots===null&&clickState.bookingDraft===null&&events.at(-1)==='render','valid click opens fresh booking form');
 clickState.side='merchant';clickState.bookingVenue=null;const n=events.length;click('a');check(clickState.bookingVenue===null&&events.length===n,'merchant cannot open customer booking action');
 check(source.includes('state.bookingCatalogUnavailable=false;state.discoveryDirectory=[];state.discoveryDirectoryUnavailable=false;state.bookingOnly=false;'),'account reset clears discovery data and filter');
 const mount=source.slice(source.indexOf('  function mountBookingSearch('),source.indexOf('  function bookingMoreButton('));
 const searchState={bookingQuery:'Trattoria',bookingOnly:false,bookingFavoritesOnly:false,bookingCity:'',discoveryMapOpen:false};
 const listeners={},input={value:'Trattoria',addEventListener:(k,f)=>listeners[k]=f},out={innerHTML:''};let rebuilds=0;
 const mountSearch=new Function('state','document','discoverySearchText','disconnectDiscoveryCovers','clearDiscoveryMap','bookingCatalogRows','mountDiscoveryCovers','mountDiscoveryMap',mount+'return mountBookingSearch;')(searchState,{getElementById:id=>id==='gd-booking-search'?input:id==='gd-booking-results'?out:null},v=>foldSearch(v).replace(/[^a-z0-9]+/g,' ').trim(),()=>{},()=>{},()=>{rebuilds++;return 'results'},()=>{},()=>{});
 mountSearch();input.value='TRATTORÍA  ';listeners.input();check(rebuilds===0&&searchState.bookingQuery===input.value,'equivalent search preserves DOM and stores typed text');
 input.value='Trattoria Garda';listeners.input();check(rebuilds===1,'meaningful search updates results once');
 input.value='Trattoria Verona';listeners.input({isComposing:true});check(rebuilds===1&&searchState.bookingQuery==='Trattoria Garda','composing text does not rebuild results prematurely');
 listeners.compositionend();check(rebuilds===2&&searchState.bookingQuery==='Trattoria Verona','completed composition updates results once');
 listeners.input();check(rebuilds===2,'following equivalent input does not redraw');
 input.isConnected=false;input.value='Detached';listeners.input();check(rebuilds===2&&searchState.bookingQuery==='Trattoria Verona','detached search cannot mutate active filters');input.isConnected=true;

 const status={textContent:''},focusCalls=[],search={value:'Garda',addEventListener:(k,f)=>listeners[k]=f,focus:o=>focusCalls.push(['search',o])},countNode={textContent:'2 ristoranti'},mapSummary={textContent:'1 di 1 risultati con posizione pubblica disponibile.'},
   mapToggle={setAttribute(name,value){this[name]=value;},addEventListener:(event,handler)=>listeners[event]=handler},
   resultList={innerHTML:'',querySelector:selector=>({
     '.gd-discovery-result-count strong':countNode,
     '.gd-discovery-map-summary':mapSummary
   })[selector] || null};let card={querySelector:()=>({focus:o=>focusCalls.push(['favorite',o])})};
 const doc={getElementById:id=>({'gd-booking-search':search,'gd-booking-results':resultList,'gd-discovery-announcement':status,'gd-discovery-map-toggle':mapToggle,'gd-discovery-place-a':card})[id]||null};
 const bindMount=new Function('state','document','discoverySearchText','disconnectDiscoveryCovers','clearDiscoveryMap','bookingCatalogRows','mountDiscoveryCovers','mountDiscoveryMap',mount+'return mountBookingSearch;')(searchState,doc,v=>foldSearch(v),()=>{},()=>{},()=>{countNode.textContent='1 ristorante';return 'filtered'},()=>{},()=>{});
 bindMount();check(status.textContent==='2 ristoranti nei risultati caricati','screen reader receives only compact result count');
 search.value='Garda';listeners.input();check(status.textContent==='1 ristorante nei risultati caricati','search updates the separate status region');
 listeners.click();
 check(mapToggle['aria-expanded']==='true','opening the map exposes its expanded state');
 check(status.textContent==='1 ristorante nei risultati caricati. '+mapSummary.textContent,'opening the map announces available positions');
 listeners.click();
 check(mapToggle['aria-expanded']==='false','closing the map exposes its collapsed state');
 check(status.textContent==='1 ristorante nei risultati caricati','closing the map clears the position announcement');
 const previousSelector=resultList.querySelector;
 resultList.querySelector=selector=>selector==='.gd-discovery-partial'?{textContent:'Risultati parziali. Premi Aggiorna per riprovare.'}:previousSelector(selector);
 bindMount();
 check(status.textContent.includes('Risultati parziali. Premi Aggiorna per riprovare.'),'partial results guidance reaches the status region');
 const emptyTitle={textContent:'Nessun preferito salvato'};
 resultList.querySelector=selector=>selector==='.gd-empty-state strong'?emptyTitle:null;
 bindMount();
 check(status.textContent===emptyTitle.textContent,'empty favorites announcement matches the visible heading');
 emptyTitle.textContent='Nessun preferito trovato';
 bindMount();
 check(status.textContent===emptyTitle.textContent,'unmatched favorite search is distinguished from no saved favorites');
 const emptyHint='Prova un altro nome o modifica i filtri per ritrovare i locali salvati.';
 resultList.querySelector=selector=>selector==='.gd-empty-state p'?{textContent:emptyHint}:selector==='.gd-empty-state strong'?emptyTitle:null;
 bindMount();
 check(status.textContent===emptyTitle.textContent+'. '+emptyHint,'empty search announces the visible recovery instruction');
 searchState.discoveryDirectoryUnavailable=true;
 bindMount();
 check(status.textContent==='Risultati non disponibili. Aggiorna per riprovare.','directory error takes precedence over empty heading');
 searchState.discoveryDirectoryUnavailable=false;
 const focusCode=source.slice(source.indexOf('  function focusDiscoveryFavorite('),source.indexOf('  function mountBookingSearch('));
 const favoriteFocus=new Function('document',focusCode+'return focusDiscoveryFavorite;')(doc);favoriteFocus('a');check(focusCalls.at(-1)[0]==='favorite'&&focusCalls.at(-1)[1].preventScroll===true,'favorite retains focus without scrolling');
 card=null;favoriteFocus('a');check(focusCalls.at(-1)[0]==='search','removed favorite returns focus to search');
 check(source.includes('id="gd-discovery-announcement" class="gd-screen-reader-status" role="status"')&&!source.includes('class="gd-discovery-results" aria-live='),'full result list is not a live region');
 const searchField=source.match(/<input id="gd-booking-search"[^>]+>/)?.[0] || '';
 check(searchField.includes('placeholder="Nome, città o indirizzo"') &&
   searchField.includes('aria-label="Cerca ristorante per nome, città o indirizzo"'),
   'visible and accessible search prompts include address lookup');
 return passed;
}
module.exports=run;
if(require.main===module)try{for(const r of run(fs.readFileSync(path.join(__dirname,'..','official.js'),'utf8')))console.log('PASS '+r);}catch(e){console.error(e);process.exitCode=1;}
