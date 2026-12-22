/* Synthetic-only DinerPass preview. No network, QR generation, real claim, or persistence. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.GoodDinerWelcomeDemo=factory();})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const isId=x=>typeof x==='string'&&UUID.test(x);
const text=x=>typeof x==='string'&&x.trim()&&x.length<=120;
const statusLabels={pending:'Da attivare',available:'Disponibile',held:'Da verificare',expired:'Scaduto',redeemed:'Utilizzato'};
const nameOf=k=>k==='discount20'?'Sconto del 20%':'Caffè offerto';
function normalize(value){
 if(!value||value.available!==true||typeof value.welcome!=='boolean'||value.threshold!==(value.welcome?5:10)||!Number.isSafeInteger(value.positive)||value.positive<0||!Array.isArray(value.venues)||value.venues.length>500||!Array.isArray(value.awards)||value.awards.length>100)return null;
 const ids=new Set(),awardIds=new Set();
 if(value.venues.some(v=>!isId(v?.restaurant_id)||ids.has(v.restaurant_id)||!ids.add(v.restaurant_id)||!text(v.name)||!Number.isSafeInteger(v.positive)||v.positive<1||typeof v.discount_eligible!=='boolean')||value.venues.reduce((s,v)=>s+v.positive,0)!==value.positive)return null;
 for(const a of value.awards){
  if(!a||!isId(a.id)||awardIds.has(a.id)||!['discount20','coffee'].includes(a.kind)||![5,10].includes(a.threshold)||!Object.hasOwn(statusLabels,a.status)||!Number.isFinite(Date.parse(a.expires_at))||!Array.isArray(a.venues)||a.venues.length>500||a.venues.some(v=>!isId(v?.id)||!text(v.name))||new Set(a.venues.map(v=>v.id)).size!==a.venues.length)return null;
  awardIds.add(a.id);
  if(a.selected_venue!==null&&!isId(a.selected_venue))return null;
  if(a.status==='pending'&&(a.selected_venue!==null||a.code!==null))return null;
  if(a.status==='available'&&(!a.venues.some(v=>v.id===a.selected_venue)||!/^GDW-[A-F0-9]{32}$/.test(a.code||'')))return null;
  if(a.status!=='available'&&a.code!==null)return null;
  if(a.kind==='discount20'&&a.venues.length>1)return null;
 }
 return value;
}
const A='30000000-0000-4000-8000-000000000001',B='30000000-0000-4000-8000-000000000002',AW='40000000-0000-4000-8000-000000000001';
const names={[A]:'Ristorante demo A',[B]:'Ristorante demo B'};
const dateText=iso=>new Intl.DateTimeFormat('it-IT',{dateStyle:'medium',timeZone:'Europe/Rome'}).format(new Date(iso));
function createDemo({merchant,allowed}){
 let root=null,scenario='progress',selected=null,redeemed=false,coffee=false,discount=false,confirmed=false;
 const active=()=>root?.isConnected&&allowed()===true;
 function snapshot(){
  if(scenario==='progress')return {available:true,welcome:true,threshold:5,positive:3,venues:[{restaurant_id:A,name:names[A],positive:2,discount_eligible:true},{restaurant_id:B,name:names[B],positive:1,discount_eligible:true}],awards:[]};
  const kind=scenario==='discount'?'discount20':'coffee',venues=kind==='discount20'?[A]:[A,B];
  if(scenario==='ordinary')return {available:true,welcome:false,threshold:10,positive:4,venues:[{restaurant_id:A,name:names[A],positive:4,discount_eligible:true}],awards:[]};
  return {available:true,welcome:false,threshold:10,positive:0,venues:[],awards:[{id:AW,kind,threshold:5,expires_at:new Date(Date.now()+60*86400000).toISOString(),status:redeemed?'redeemed':scenario==='held'?'held':selected?'available':'pending',selected_venue:selected,code:selected&&!redeemed&&scenario!=='held'?'GDW-'+'A'.repeat(32):null,venues:venues.map(id=>({id,name:names[id]}))}]};
 }
 function draw(){
  if(!active())return;const doc=root.ownerDocument;root.replaceChildren();
  const el=(tag,s,cls)=>{const n=doc.createElement(tag);if(s!=null)n.textContent=String(s);if(cls)n.className=cls;return n;};
  const button=(label,fn)=>{const b=el('button',label,'btn btn-outline btn-block');b.type='button';b.addEventListener('click',()=>{if(active())fn();});return b;};
  const card=el('section',null,'card stack gd-welcome-card');card.setAttribute('data-welcome-demo','');root.append(card);
  card.append(el('span','GOODDINER REWARDS · ANTEPRIMA','label'));
  card.append(el('h2',merchant?'Adesione ai premi':'Il tuo prossimo premio'));
  card.append(el('p','Simulazione con dati fittizi. Nessun premio reale o impegno economico.','small muted'));
  if(merchant){
   for(const [key,label] of [['coffee','Offro un espresso ai clienti aventi diritto'],['discount','Offro uno sconto del 20% nel mio locale']]){
    const l=el('label',null,'gd-welcome-optin'),i=doc.createElement('input');i.type='checkbox';i.checked=key==='coffee'?coffee:discount;i.dataset.welcomeOffer=key;
    i.addEventListener('change',()=>{if(!active())return;if(key==='coffee')coffee=i.checked;else discount=i.checked;confirmed=false;card.querySelector('[data-welcome-feedback]').textContent='Modifiche non confermate.';});
    l.append(i,el('span',label));card.append(l);
   }
   card.append(el('p','La partecipazione è volontaria. Il costo è a carico del locale. I premi già maturati restano da onorare.','small muted'));
   const feedback=el('p',confirmed?'Scelte demo confermate.':'Nessuna adesione reale.','small');feedback.setAttribute('role','status');feedback.dataset.welcomeFeedback='1';
   card.append(button('Conferma scelte demo',()=>{confirmed=true;draw();}),feedback);return;
  }
  const label=el('label','Scenario dimostrativo','gd-welcome-optin'),select=doc.createElement('select');select.dataset.welcomeScenario='1';
  for(const [id,title] of [['progress','3 presenze su 5'],['discount','Sconto maturato'],['coffee','Caffè maturato'],['ordinary','Programma ordinario'],['held','Premio da verificare']]){const opt=el('option',title);opt.value=id;opt.selected=id===scenario;select.append(opt);}
  select.addEventListener('change',()=>{if(active()){scenario=select.value;selected=null;redeemed=false;draw();}});label.append(select);card.append(label);
  const data=normalize(snapshot());if(!data){card.append(el('p','Progresso non verificato.'));return;}
  const heading=el('div',null,'gd-welcome-head');heading.append(el('strong',data.welcome?'Bonus di benvenuto QR':'Programma ordinario'),el('span',data.positive+' / '+data.threshold,'pill'));card.append(heading);
  const p=doc.createElement('progress');p.value=Math.min(data.positive,data.threshold);p.max=data.threshold;p.setAttribute('aria-label','Presenze positive complessive');card.append(p);
  card.append(el('p','Sconto 20%: '+data.threshold+' nello stesso locale aderente. Caffè: '+data.threshold+' in almeno due locali. Contano visite confermate con voto valido da 8 a 10.','small muted'));
  for(const v of data.venues){const row=el('div',null,'gd-welcome-venue');row.append(el('strong',v.name),el('span',v.positive+' / '+data.threshold));const bar=doc.createElement('progress');bar.value=Math.min(v.positive,data.threshold);bar.max=data.threshold;bar.setAttribute('aria-label',v.name+' presenze positive');row.append(bar);card.append(row);}
  for(const a of data.awards){
   const item=el('article',null,'gd-welcome-award stack');item.append(el('strong',nameOf(a.kind)),el('span',statusLabels[a.status],'pill'),el('p','Valido fino al '+dateText(a.expires_at),'small muted'));
   if(a.status==='pending'){const pick=doc.createElement('select');pick.setAttribute('aria-label','Locale di riscatto demo');pick.dataset.welcomeVenue='1';for(const v of a.venues){const o=el('option',v.name);o.value=v.id;pick.append(o);}item.append(pick,button('Attiva premio demo',()=>{if(a.venues.some(v=>v.id===pick.value)){selected=pick.value;draw();}}));}
   else if(a.status==='available'){item.append(el('p','Presso '+names[a.selected_venue]),el('p','Codice dimostrativo non valido.','small muted'),button('Simula riscatto',()=>{redeemed=true;draw();}));}
   else if(a.status==='held'){item.append(el('p','Premio non disponibile al riscatto finché la verifica non è conclusa.','small muted'));}
   card.append(item);
  }
  card.append(el('p','Il bonus è unico. Dopo il primo premio si riparte da 10 nuove presenze positive.','small muted'));
 }
 return {attach(next){root=next;draw();}};
}
return {normalize,createDemo};
});
