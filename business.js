/* GoodDiner Business. Fail closed until official domain, CAPTCHA and privacy are approved. */
(() => {
  'use strict';
  const cfg=window.GOODDINER_PUBLIC_CONFIG||{};
  const form=document.getElementById('business-lead-form');
  const disabled=document.getElementById('lead-disabled');
  const message=document.getElementById('business-lead-message');
  const privacyLink=document.getElementById('business-privacy-link');
  const url=String(cfg.businessPrivacyUrl||'').trim();
  let approvedPrivacy=false;
  try {
    const parsed=new URL(url);
    approvedPrivacy=parsed.href==='https://www.gooddiner.it/privacy-business.html'&&!parsed.username&&!parsed.password&&cfg.businessPrivacyVersion==='business-invite-v3';
  } catch {}
  const active=cfg.businessLeadIntakeEnabled===true
    &&location.origin==='https://www.gooddiner.it'
    &&approvedPrivacy
    &&Boolean(String(cfg.turnstileSiteKey||'').trim())
    &&String(cfg.supabaseUrl||'')==='https://ixczkhmvbjszgmlqznlk.supabase.co'
    &&String(cfg.supabasePublishableKey||'').startsWith('sb_publishable_');
  if(!active||!form||!disabled||!privacyLink||!message)return;
  const captcha=window.GoodDinerCaptcha;
  if(typeof captcha?.take!=='function'||typeof captcha?.resetFor!=='function'||typeof captcha?.mount!=='function')return;
  privacyLink.href=url;
  disabled.hidden=true;
  form.hidden=false;
  try{captcha.mount();}catch{form.hidden=true;disabled.hidden=false;return;}
  let pending=false;
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(pending)return;
    message.textContent='';
    const restaurant=String(form.elements.restaurant.value||'').trim();
    const city=String(form.elements.city.value||'').trim();
    const email=String(form.elements.email.value||'').trim().toLowerCase();
    const consent=Boolean(form.elements.contactConsent.checked);
    if(!consent||restaurant.length<3||restaurant.length>100||city.length<2||city.length>100||
       email.length<5||email.length>254||!/^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(email)){
      message.textContent='Controlla i campi e conferma la richiesta di contatto.';
      return;
    }
    let token;
    try{token=captcha.take(form,true);if(typeof token!=='string'||!token.trim())throw Error('missing challenge');}
    catch{message.textContent='Completa la verifica anti-bot prima di proseguire.';return;}
    const button=form.querySelector('button[type="submit"]');
    pending=true;
    button.disabled=true;
    form.setAttribute('aria-busy','true');
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),15000);
    try{
      const request=await fetch(cfg.supabaseUrl+'/functions/v1/business-pilot-lead',{
        method:'POST',signal:controller.signal,credentials:'omit',cache:'no-store',
        headers:{'Content-Type':'application/json','apikey':cfg.supabasePublishableKey},
        body:JSON.stringify({restaurant_name:restaurant,city,email,contact_requested:consent,captcha_token:token,privacy_version:cfg.businessPrivacyVersion})
      });
      if(!request.ok){
        if(request.status===429)throw Error('Troppe richieste. Riprova in un altro momento.');
        throw Error('Invio non disponibile. Nessuna attivazione o pagamento è stato effettuato.');
      }
      const result=await request.json();
      if(request.status!==202||result?.status!=='received')throw Error('Non è stato possibile confermare la richiesta. Riprova.');
      form.reset();
      message.textContent='Richiesta ricevuta. Verificheremo il locale e ti ricontatteremo. Nessun costo o impegno.';
    }catch(error){message.textContent=controller.signal.aborted?'Connessione lenta. Non possiamo confermare la richiesta: riprova più tardi.':(error?.message==='Troppe richieste. Riprova in un altro momento.'?error.message:'Invio non confermato. Nessuna attivazione o pagamento è stato effettuato.');}
    finally{clearTimeout(timer);pending=false;button.disabled=false;form.removeAttribute('aria-busy');try{captcha.resetFor(form);}catch{form.hidden=true;disabled.hidden=false;}}
  });
})();
