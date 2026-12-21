'use strict';
function allowedQA(host,protocol,config){return config?.qaOnly===true&&protocol==='https:'&&/^(?:buontavolo|gooddiner)-[a-z0-9]+-alexs-projects-6caacd12\.vercel\.app$/.test(host)&&config.supabaseUrl==='https://mjyrzssdsxojbbahaome.supabase.co'}
function resolvedRole(uid,profile,applications,restaurants,invite){
  if(!uid||profile?.id!==uid||!applications||applications.error||!Array.isArray(applications.data)||!restaurants||restaurants.error||!Array.isArray(restaurants.data)||!invite||invite.error||typeof invite.data!=='boolean')return null;
  if(applications.data.length||restaurants.data.some(r=>r?.owner_id===uid)||invite.data===true)return 'merchant';
  return profile.role==='merchant'?null:'customer';
}
const qaStartup=Object.freeze({allowedQA,resolvedRole});
if(typeof module==='object'&&module.exports)module.exports=qaStartup;
if(typeof window!=='undefined'){
  window.GoodDinerQAStartup=qaStartup;
  const boot=document.querySelector('.boot');
  if(boot){
    const status=boot.querySelector('[data-qa-boot-status]'),retry=boot.querySelector('[data-qa-boot-retry]');
    retry?.addEventListener('click',()=>window.location.reload());
    setTimeout(()=>{if(boot.isConnected&&status)status.textContent='Verifica della connessione e del profilo in corso…';},2500);
    setTimeout(()=>{if(boot.isConnected){if(status)status.textContent='L’apertura richiede più tempo del previsto. Controlla la rete oppure riprova.';if(retry)retry.hidden=false;}},10000);
  }
}
