/* Release-gated integration; no localStorage, no automatic write retries, no auth override. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./welcome-qr-attribution.js'),require('./welcome-reward-demo.js'));else root.GoodDinerWelcomeRuntime=factory(root.GoodDinerWelcomeQR,root.GoodDinerWelcomeDemo);})(typeof globalThis==='object'?globalThis:this,function(QR,DTO){
'use strict';
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i,CODE=/^GDW-[A-F0-9]{32}$/,TOKEN=/^[a-f0-9]{64}$/;
const id=x=>typeof x==='string'&&UUID.test(x);
function createClient({rpc,context}){
 if(!QR||!DTO||typeof rpc!=='function'||typeof context!=='function')throw Error('WELCOME_CONTEXT');
 function capture(role){const c=context();if(!c||!id(c.id)||c.epoch==null||c.role!==role||role==='merchant'&&!id(c.venue))throw Error('WELCOME_CONTEXT');return {id:c.id,epoch:c.epoch,role,venue:c.venue||null};}
 function current(c){const n=context();return !!n&&n.id===c.id&&n.epoch===c.epoch&&n.role===c.role&&(n.venue||null)===c.venue;}
 async function call(c,name,args){if(!current(c))throw Error('WELCOME_STALE');const r=await rpc(name,args);if(!current(c))throw Error('WELCOME_STALE');if(!r||r.error)throw Error('WELCOME_UNVERIFIED');return r.data;}
 function verifiedMarketing(d,c){if(!d||d.restaurant_id!==c.venue||typeof d.coffee!=='boolean'||typeof d.discount!=='boolean'||d.campaign_id!==null&&!id(d.campaign_id)||Object.hasOwn(d,'token')||!Number.isInteger(d.slots_remaining)||d.slots_remaining<0||d.slots_remaining>500)throw Error('WELCOME_RECEIPT');return d;}
 async function progress(){const c=capture('customer'),d=await call(c,'gooddiner_welcome_progress_qa',{});if(d?.available===false)return d.legacy===true?{available:false,legacy:true}:{available:false};const p=DTO.normalize(d);if(!p)throw Error('WELCOME_RECEIPT');return p;}
 async function marketing(){const c=capture('merchant');return verifiedMarketing(await call(c,'gooddiner_welcome_marketing_qa',{p_venue:c.venue}),c);}
 async function offer(coffee,discount){const c=capture('merchant');if(typeof coffee!=='boolean'||typeof discount!=='boolean')throw Error('WELCOME_INPUT');if(await call(c,'gooddiner_welcome_offer_qa',{p_venue:c.venue,p_coffee:coffee,p_discount:discount})!==true)throw Error('WELCOME_RECEIPT');return true;}
 async function campaign(){const c=capture('merchant'),d=await call(c,'gooddiner_welcome_campaign_qa',{p_venue:c.venue,p_replace:false});if(d?.restaurant_id!==c.venue||!id(d.campaign_id)||!TOKEN.test(d.token||''))throw Error('WELCOME_RECEIPT');return {campaign_id:d.campaign_id,link:QR.makeLink(c.venue,d.token)};}
 async function reprint(href){const c=capture('merchant'),p=QR.parse(href);if(!p||p.restaurant_id!==c.venue)throw Error('WELCOME_INPUT');const d=await call(c,'gooddiner_welcome_reprint_qa',{p_venue:c.venue,p_token:p.token});if(d?.restaurant_id!==c.venue||!id(d.campaign_id))throw Error('WELCOME_RECEIPT');return {campaign_id:d.campaign_id,link:QR.makeLink(c.venue,p.token)};}
 async function claim(award,venue){const c=capture('customer');if(!id(award)||!id(venue))throw Error('WELCOME_INPUT');const d=await call(c,'gooddiner_welcome_claim_qa',{p_award:award,p_venue:venue});if(d?.id!==award||!CODE.test(d.code||'')||!['coffee','discount20'].includes(d.kind)||!Number.isFinite(Date.parse(d.expires_at)))throw Error('WELCOME_RECEIPT');return {id:d.id,kind:d.kind,expires_at:d.expires_at};}
 async function redeem(visit,code){const c=capture('merchant');if(!id(visit)||typeof code!=='string'||!CODE.test(code))throw Error('WELCOME_INPUT');const d=await call(c,'gooddiner_welcome_redeem_qa',{p_venue:c.venue,p_visit:visit,p_code:code});if(d?.ok!==true||d.kind==='discount20'&&d.discount_percent!==20||d.kind==='coffee'&&d.discount_percent!==null||!['coffee','discount20'].includes(d.kind))throw Error('WELCOME_RECEIPT');return {kind:d.kind,discount_percent:d.discount_percent};}
 return {capture,current,progress,marketing,offer,campaign,reprint,claim,redeem};
}
function signupMetadata(href,entry){if(!entry)return {};const base={gd_marketing_restaurant:entry.id,gd_marketing_channel:entry.channel},p=QR?.parse(href);return p&&p.restaurant_id===entry.id&&entry.channel==='flyer'?{...base,gd_welcome_campaign:p.token}:base;}
function mount(root,{client,mode,printFlyer,onWalletState,confirmedVisits=[]}){
 const role=mode==='wallet'?'customer':'merchant',scope=client.capture(role),doc=root.ownerDocument;
 let disposed=false,busy=false,data=null,flyer=null,message='Caricamento…',visibilityEpoch=0;
 const active=()=>!disposed&&root.isConnected&&!doc.hidden&&client.current(scope);
 const el=(tag,txt,cls)=>{const n=doc.createElement(tag);if(txt!=null)n.textContent=String(txt);if(cls)n.className=cls;return n;};
 const kind=k=>k==='discount20'?'Sconto del 20%':'Caffè offerto';
 const status={pending:'Da attivare',available:'Disponibile',held:'Da verificare',expired:'Scaduto',redeemed:'Utilizzato'};
 function reportWallet(value){if(mode==='wallet'&&typeof onWalletState==='function')onWalletState(value);}
 function clear(){data=null;flyer=null;reportWallet(null);root.replaceChildren();}
 function button(label,fn){const b=el('button',label,'btn btn-outline btn-block');b.type='button';b.disabled=busy;b.addEventListener('click',ev=>{ev.preventDefault();ev.stopPropagation();if(active()&&!busy)void fn();});return b;}
 function field(label,type){const wrap=el('label',label,'gd-welcome-optin'),input=doc.createElement('input');input.type=type;wrap.append(input);return {wrap,input};}
 async function run(task,{write=false,refresh=false}={}){
  if(!active()||busy)return;busy=true;reportWallet(null);const ticket=visibilityEpoch,stillActive=()=>active()&&ticket===visibilityEpoch;
  for(const x of root.querySelectorAll('button,input,select'))x.disabled=true;
  const live=root.querySelector('[role=status]');if(live)live.textContent='Verifica in corso…';
  let committed=false;
  try{await task(stillActive);committed=true;if(refresh)data=mode==='wallet'?await client.progress():await client.marketing();message=write?'Operazione confermata.':'Dati verificati.';}
  catch{data=null;flyer=null;message=committed?'Operazione confermata; stato da aggiornare.':'Esito da verificare. Aggiorna lo stato prima di riprovare.';}
  finally{busy=false;if(active()&&ticket===visibilityEpoch)draw();else{clear();if(active()){message='Aggiorna per consultare i premi.';draw();}}}
 }
 async function refresh(){return run(async()=>{data=mode==='wallet'?await client.progress():mode==='marketing'?await client.marketing():{};});}
 function draw(){
  if(!active()){clear();return;}
  root.replaceChildren();
  const card=el('section',null,'card stack gd-welcome-card');root.append(card);
  card.append(el('span','GOODDINER REWARDS','label'),el('h2',mode==='wallet'?'I tuoi nuovi premi':mode==='marketing'?'Bonus di benvenuto QR':'Riscatta un nuovo premio'));
  const info=el('p',message,'small muted');info.setAttribute('role','status');card.append(info,button('Aggiorna premi',refresh));
  if(!data)return;
  if(mode==='wallet'){
   reportWallet(data);
   if(!data.available){card.append(el('p',data.legacy===true?'Il tuo account resta nel programma storico.':'Il nuovo programma premi non risulta disponibile per questo account.'));return;}
   const h=el('div',null,'gd-welcome-head');h.append(el('strong',data.welcome?'Bonus di benvenuto QR':'Programma ordinario'),el('span',data.positive+' / '+data.threshold,'pill'));card.append(h);
   const p=doc.createElement('progress');p.value=Math.min(data.positive,data.threshold);p.max=data.threshold;p.setAttribute('aria-label','Presenze positive complessive');card.append(p);
   card.append(el('p','Sconto del 20% nello stesso locale aderente oppure caffè in almeno due locali. Contano visite confermate con valutazioni valide da 8 a 10.','small muted'));
   for(const v of data.venues){const row=el('div',null,'gd-welcome-venue');row.append(el('strong',v.name),el('span',v.positive+' / '+data.threshold));const b=doc.createElement('progress');b.value=Math.min(v.positive,data.threshold);b.max=data.threshold;b.setAttribute('aria-label',v.name+' presenze positive');row.append(b);card.append(row);}
   for(const a of data.awards){
    const row=el('article',null,'gd-welcome-award stack');row.append(el('strong',kind(a.kind)),el('span',status[a.status],'pill'),el('p','Scadenza: '+new Intl.DateTimeFormat('it-IT',{dateStyle:'medium',timeZone:'Europe/Rome'}).format(new Date(a.expires_at)),'small muted'));
    if(a.status==='pending'&&a.venues.length){const sel=doc.createElement('select');sel.setAttribute('aria-label','Locale di riscatto');for(const v of a.venues){const o=el('option',v.name);o.value=v.id;sel.append(o);}row.append(sel,button('Attiva in questo locale',()=>{const v=sel.value;if(!a.venues.some(x=>x.id===v)||!doc.defaultView.confirm('Confermi la scelta del locale?'))return;return run(()=>client.claim(a.id,v),{write:true,refresh:true});}));}
    if(a.status==='available'){row.append(el('p',a.venues.find(v=>v.id===a.selected_venue)?.name||''),el('code',a.code,'reward-code'),el('p','Mostra il codice al ristoratore durante una visita successiva confermata.','small muted'));}
    if(a.status==='held'||a.status==='pending'&&!a.venues.length)row.append(el('p','Contatta l’assistenza per verificare il premio.','small muted'));
    card.append(row);
   }
   return;
  }
  if(mode==='marketing'){
   const c=field('Offro un espresso','checkbox'),d=field('Offro il 20% di sconto','checkbox');c.input.checked=data.coffee;d.input.checked=data.discount;
   card.append(c.wrap,d.wrap,el('p','Adesione facoltativa; costo a carico del locale. Rispetta gli impegni già maturati.','small muted'),el('p','Bonus riservato ai primi 500 nuovi clienti verificati da QR promozionale, complessivi nella rete GoodDiner. Sito e link social mantengono la soglia 10.','small muted'),button('Salva adesione',()=>{const coffee=c.input.checked,discount=d.input.checked;if(!doc.defaultView.confirm('Confermi le condizioni di partecipazione?'))return;return run(()=>client.offer(coffee,discount),{write:true,refresh:true});}));
   card.append(el('p',data.slots_remaining===0?'Promozione esaurita: le nuove iscrizioni proseguono con la soglia ordinaria.':data.slots_remaining+' posti promozionali disponibili al momento.','small muted'));
   if(data.slots_remaining===0)return;
   if(!data.campaign_id&&(data.coffee||data.discount))card.append(button('Crea campagna QR bonus',()=>{if(!doc.defaultView.confirm('Crea una nuova campagna QR per il tuo locale?'))return;return run(async()=>{flyer=await client.campaign();},{write:true,refresh:true});}));
   if(data.campaign_id){
    card.append(el('p','Campagna attiva. Usa lo stesso QR per locandine A5 e adesivi. Conserva PDF o link originario. Usa i nuovi materiali promozionali per le prime stampe.','small muted'));
    const f=field('Link promozionale già salvato','url');f.input.maxLength=2048;f.input.autocomplete='off';f.input.spellcheck=false;card.append(f.wrap,button('Verifica link per ristampa',()=>{const link=f.input.value.trim();return run(async()=>{flyer=await client.reprint(link);},{refresh:true});}));
   }
   if(flyer&&flyer.campaign_id===data.campaign_id){
    const link=el('p',flyer.link,'small');link.style.overflowWrap='anywhere';card.append(link);
    if(typeof printFlyer==='function')for(const [format,label] of [['flyer','Locandina A5'],['sticker','Adesivo vetrina']])for(const vector of [false,true])card.append(button('Scarica '+label+' bonus '+(vector?'SVG':'PDF'),()=>{const link=QR.materialLink(format,scope.venue,flyer.link);return run(async(stillActive)=>{const receipt=await client.reprint(link);if(!stillActive())throw Error('WELCOME_STALE');await printFlyer(receipt.link,format,vector,stillActive);});}));
   }
   return;
  }
  const visits=confirmedVisits.filter(v=>id(v.id)&&v.restaurant_id===scope.venue&&v.status==='confirmed');
  if(!visits.length){card.append(el('p','Nessuna visita confermata disponibile.'));return;}
  const select=doc.createElement('select');select.setAttribute('aria-label','Visita confermata');
  for(const v of visits){const o=el('option',String(v.guest_nickname||'Cliente').slice(0,80));o.value=v.id;select.append(o);}
  const code=field('Codice del nuovo premio','text');code.input.maxLength=36;code.input.autocomplete='off';code.input.spellcheck=false;
  card.append(select,code.wrap,button('Convalida nuovo premio',()=>{const visit=select.value,value=code.input.value.trim();if(!visits.some(x=>x.id===visit)||!CODE.test(value)||!doc.defaultView.confirm('Confermi il riscatto monouso?'))return;return run(async()=>{const r=await client.redeem(visit,value);data={redeemed:r.kind};},{write:true});}));
  if(data.redeemed)card.append(el('p',kind(data.redeemed)+' · riscatto confermato.','pill'));
 }
 const hide=()=>{if(doc.hidden){visibilityEpoch++;clear();}else if(active()&&!busy){draw();void refresh();}};
 doc.addEventListener('visibilitychange',hide);draw();void refresh();
 return {dispose(){disposed=true;clear();doc.removeEventListener('visibilitychange',hide);}};
}
return {createClient,signupMetadata,mount};
});
