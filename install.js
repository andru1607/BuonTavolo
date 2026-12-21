/* Installation is user initiated. Never pretend that an OS prompt is available. */
(() => {
  'use strict';
  const w=window,d=document,n=navigator;
  let deferred=null,installed=false,opening=false;
  const displayMode=w.matchMedia?.('(display-mode: standalone)');
  const standalone=()=>installed||n.standalone===true||displayMode?.matches===true;
  const sync=()=>d.documentElement.classList.toggle('gd-installed',standalone());
  w.addEventListener('beforeinstallprompt',event=>{event.preventDefault();deferred=event;sync();});
  w.addEventListener('appinstalled',()=>{installed=true;deferred=null;sync();});
  if(displayMode?.addEventListener)displayMode.addEventListener('change',sync);else displayMode?.addListener?.(sync);
  sync();
  function instructions(){
    const ua=n.userAgent||'',ios=/iPhone|iPad|iPod/i.test(ua)||(n.platform==='MacIntel'&&n.maxTouchPoints>1),android=/Android/i.test(ua),mac=/Mac/i.test(n.platform||ua);
    if(ios)return 'Apri il menu Condividi del browser, seleziona “Aggiungi alla schermata Home” e conferma. Se disponibile, lascia attivo “Apri come app web”. Se non trovi la voce, apri GoodDiner in Safari.';
    if(android)return 'Apri il menu del browser (tre puntini), scegli “Installa app” oppure “Aggiungi alla schermata Home” e conferma. Se non trovi la voce, usa Chrome o un browser compatibile.';
    if(mac&&/Safari/i.test(ua)&&!/Chrome|CriOS|Edg/i.test(ua))return 'In Safari su Mac, scegli File → Aggiungi al Dock e conferma.';
    return 'Apri il menu del browser e cerca “Installa GoodDiner”, “Installa app” o “Aggiungi alla schermata Home”. Se non disponibile, apri il sito in Chrome o Edge.';
  }
  function showInstructions(trigger){
    const message=instructions();
    if(!w.HTMLDialogElement||!d.createElement){w.alert(message);return;}
    const old=d.getElementById('gd-install-dialog');if(old){if(!old.open)old.showModal();return;}
    const dialog=d.createElement('dialog');dialog.id='gd-install-dialog';dialog.className='gd-install-dialog';
    dialog.setAttribute('aria-labelledby','gd-install-title');
    const title=d.createElement('h2');title.id='gd-install-title';title.textContent='Installa GoodDiner';
    const p=d.createElement('p');p.textContent=message;
    const close=d.createElement('button');close.type='button';close.className='btn btn-dark';close.textContent='Ho capito';close.addEventListener('click',()=>dialog.close());
    dialog.append(title,p,close);d.body.append(dialog);dialog.addEventListener('close',()=>{dialog.remove();if(trigger?.isConnected)trigger.focus?.();},{once:true});
    try{dialog.showModal();close.focus?.();}catch{dialog.remove();w.alert(message);}
  }
  d.addEventListener('click',async event=>{
    const button=event.target?.closest?.('[data-gd-install]');if(!button)return;
    event.preventDefault();if(standalone()||opening)return;
    if(!deferred){showInstructions(button);return;}
    const prompt=deferred;deferred=null;opening=true;
    try{await prompt.prompt();await prompt.userChoice;}catch{showInstructions(button);}finally{opening=false;sync();}
  });
  // Only install the official application shell on the verified domain; no demo or auth query caching.
  if(w.location.hostname==='www.gooddiner.it'&&!w.location.search&&!w.location.hash&&['/','/index.html','/scopri.html'].includes(w.location.pathname)&&'serviceWorker' in n){
    const sw=n.serviceWorker;
    let hadController=Boolean(sw.controller),registration=null,lastCheck=0,checking=false;
    const showUpdate=()=>{
      if(!['/','/index.html'].includes(w.location.pathname)||d.getElementById?.('gd-update-banner')||!d.body||!d.createElement)return;
      const bar=d.createElement('aside');bar.id='gd-update-banner';bar.className='gd-update-banner';bar.setAttribute('role','status');
      const message=d.createElement('span');message.textContent='Aggiornamento GoodDiner disponibile.';
      const reload=d.createElement('button');reload.type='button';reload.textContent='Aggiorna';reload.addEventListener('click',()=>{const state=w.GD?.state,editing=Boolean(d.activeElement?.closest?.('form'))||['review-compose','dispute-compose','void-compose','venue-review-compose','venue-page-edit','reset','signup','signup-customer','signup-merchant'].includes(state?.view)||Boolean(state?.bookingDraft||state?.customerBookingEdit);if(state?.busy||editing){message.textContent='Completa o chiudi l’operazione in corso, poi aggiorna GoodDiner.';return;}w.location.reload();});
      const later=d.createElement('button');later.type='button';later.textContent='Dopo';later.addEventListener('click',()=>bar.remove());
      bar.append(message,reload,later);d.body.append(bar);
    };
    sw.addEventListener?.('controllerchange',()=>{if(hadController&&sw.controller)showUpdate();hadController=Boolean(sw.controller);});
    async function checkUpdate(){
      if(!registration?.update||checking||d.visibilityState==='hidden'||n.onLine===false)return;
      const now=Date.now();if(now-lastCheck<60000)return;lastCheck=now;checking=true;
      try{await registration.update();}catch{}finally{checking=false;}
    }
    n.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'}).then(reg=>{registration=reg;void checkUpdate();}).catch(()=>{});
    d.addEventListener('visibilitychange',()=>{if(d.visibilityState==='visible')void checkUpdate();});
    w.addEventListener('pageshow',()=>void checkUpdate());
    w.addEventListener('online',()=>void checkUpdate());
  }
})();
