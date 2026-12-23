'use strict';
// Reproducible private hosted QA overlay. Never use as a production build.
// Pass only the QA publishable key at deployment time; never store the key here.
function makeOverlay(source,html,key,commit,{enableRewards=false,enablePush=false,qrSource=''}={}){
 if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)||!/^[a-f0-9]{40}$/.test(commit))throw Error('QA_KEY_OR_SHA_INVALID');
 const qa='mjyrzssdsxojbbahaome';
 const guard="if(!/^gooddiner(?:-qa)?-[a-z0-9-]+-alexs-projects-6caacd12\\.vercel\\.app$/.test(location.hostname))throw Error('QA_HOST_REQUIRED');\n";
 const once=(s,a,b)=>{if(s.split(a).length!==2)throw Error('Unexpected overlay anchor: '+a.slice(0,100));return s.replace(a,b);};
 let js=once(source,"const PROJECT_REF='ixczkhmvbjszgmlqznlk';","const PROJECT_REF='"+qa+"';");
 js=once(js,"const AUTH_RETURN_URL='https://www.gooddiner.it/';","const AUTH_RETURN_URL=location.origin+'/';");
 // Restrict authenticated login to the existing synthetic QA suffix. No signup,
 // password/reset/recovery flows or MFA enrollment on this preview.
 js=once(js,"if(!form?.id)return;ev.preventDefault();if(state.busy)return;","if(!form?.id)return;ev.preventDefault();if(/signup|resend|reset|recovery|password/i.test(form.id)){toast('Azione non disponibile in QA.');return;}if(form.id==='signin-form'&&!/^[a-z0-9-]+@gooddiner-qa\\.invalid$/.test(String(form.elements.email.value).trim().toLowerCase())){toast('Usa esclusivamente un account QA.');return;}if(state.busy)return;");
 js=once(js,"async function init(){const preview=","async function init(){if(!window.GoodDinerQAStartup?.allow("+String(enablePush===true)+")){window.GoodDinerQAStartup?.fail('Indirizzo di prova non valido.');return;}const preview=");
 js=once(js,"GD.init();","GD.init().catch(()=>window.GoodDinerQAStartup?.fail('Impossibile avviare GoodDiner QA.'));");
 js=once(js,"detectSessionInUrl:true","detectSessionInUrl:false");
 js=once(js,"if(welcomeReleaseGate)await prepareWelcomeIntegration();","if(welcomeReleaseGate)await readWithDeadline(()=>prepareWelcomeIntegration(),12000);");
 if(!js.includes('const welcomeReleaseGate=false;'))throw Error('QA_WELCOME_GATE_CHANGED');
 let qr=null;
 if(enableRewards===true){
  js=once(js,'const welcomeReleaseGate=false;','const welcomeReleaseGate=true;');
  qr=once(qrSource,"const origins=new Set(['https://www.gooddiner.it','https://gooddiner.it']);","const origins=new Set([location.origin]);");
  qr=once(qr,"new URL('https://www.gooddiner.it/')","new URL('/',location.origin)");
  js=once(js,"async function marketingDownload(r,key,vector=false,bonusLink=null,stillActive=null){","async function marketingDownload(r,key,vector=false,bonusLink=null,stillActive=null){throw Error('Materiale QA: non distribuire o stampare.');");
 }

 html=once(html,'<script defer src="/gd-web-analytics.js"></script>','');
 html=once(html,'<script type="module" src="/official.js"></script>','<script src="/qa-startup.js"></script>\n<script id="gd-qa-main" type="module" src="/official.js"></script>');
 if(enablePush!==true)html=once(html,'<link rel="manifest" href="/manifest.webmanifest">','');
 html=once(html,'<link rel="stylesheet" href="/install.css">','');
 html=once(html,'<script src="/install.js" defer></script>',enablePush===true?'<script src="/qa-install.js" defer></script>':'');
 html=once(html,'<body class="gooddiner-app">','<body class="gooddiner-app"><div style="background:#421c39;color:white;text-align:center;padding:8px;font:600 12px system-ui">GOODDINER QA · SOLO ACCOUNT FITTIZI · '+commit.slice(0,8)+'</div>');
 const config={supabaseUrl:'https://'+qa+'.supabase.co',supabasePublishableKey:key,registrationEnabled:false,registrationMode:'invite',turnstileSiteKey:'',signupCaptchaRequired:false,personalReviewsEnabled:true,structuredReviewsEnabled:true,factualNoShowEnabled:false,mfaSetupEnabled:false,reputationSharingEnabled:false,bookingReputationEnabled:false,rewardsEnabled:enableRewards===true,businessLeadIntakeEnabled:false,businessPrivacyUrl:''};
 const csp="default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://"+qa+".supabase.co wss://"+qa+".supabase.co https://cdn.jsdelivr.net; form-action 'self'; media-src 'self' blob:; worker-src 'self' blob:; upgrade-insecure-requests";
 const vercel=JSON.stringify({version:2,framework:null,headers:[{source:"/(.*)",headers:[{key:"Cache-Control",value:"no-store"},{key:"X-Robots-Tag",value:"noindex, nofollow"},{key:"X-Content-Type-Options",value:"nosniff"},{key:"Referrer-Policy",value:"no-referrer"},{key:"Content-Security-Policy",value:csp}]}]},null,2);
 const files={"official.js":guard+js,"config.js":guard+"window.GOODDINER_PUBLIC_CONFIG="+JSON.stringify(config)+";\n","index.html":html,"vercel.json":vercel,"robots.txt":"User-agent: *\nDisallow: /\n","qa-build.json":JSON.stringify({sourceCommit:commit,environment:"hosted-qa",features:enableRewards===true?"structured reviews; QA rewards; sharing disabled":"structured reviews; rewards and sharing disabled",rewards:enableRewards===true,push:enablePush===true,sharing:false,registration:false})};
 files["qa-startup.js"]=guard+"(function(){\n'use strict';\nfunction fail(message){\n const root=document.getElementById('app');\n if(!root||!root.querySelector('.boot'))return;\n const section=document.createElement('main');section.className='container';section.setAttribute('role','alert');\n const title=document.createElement('h2');title.textContent=message||'Apertura non riuscita';\n const p=document.createElement('p');p.textContent='Verifica la connessione e riprova. Usa il link di accesso QA autorizzato.';\n const button=document.createElement('button');button.type='button';button.className='btn btn-dark';button.textContent='Riprova';button.addEventListener('click',()=>location.reload());\n section.append(title,p,button);root.replaceChildren(section);\n}\nfunction allow(push){\n // Vercel authentication is enforced on the server. Browser-added parameters\n // are not credentials for the app. Discard all of them before app/Auth startup.\n const q=new URLSearchParams(location.search);\n const inbox=q.getAll('gd_notifications');\n const search=push&&inbox.length===1&&inbox[0]==='1'?'?gd_notifications=1':'';\n const clean='/'+search;\n if(location.pathname==='/'&&location.search===search&&!location.hash)return true;\n try{\n  history.replaceState(null,'',clean);\n  if(location.pathname==='/'&&location.search===search&&!location.hash)return true;\n }catch{}\n // If a webview blocks history replacement, navigate to the clean same-origin\n // URL. Never initialize Auth or a privileged route on an unclean URL.\n try{location.replace(clean);}catch{}\n return false;\n}\nwindow.GoodDinerQAStartup={allow,fail};\nwindow.addEventListener('error',event=>{if(event.target?.id==='gd-qa-main')fail('Caricamento dell’app non riuscito.');},true);\nsetTimeout(()=>fail('L’apertura di GoodDiner sta impiegando troppo tempo.'),25000);\n})();";
 if(qr!==null)files["client/candidates/welcome-qr-attribution.js"]=guard+qr;
 if(enablePush===true){
  files["qa-install.js"]=guard+"if(isSecureContext&&'serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js',{scope:'/'}).catch(()=>{});";
  files["manifest.webmanifest"]=JSON.stringify({name:"GoodDiner QA",short_name:"GD QA",id:"/",start_url:"/",scope:"/",display:"standalone",theme_color:"#421C39",background_color:"#421C39",icons:[{src:"/icons/icon-192.png",sizes:"192x192",type:"image/png"},{src:"/icons/icon-512.png",sizes:"512x512",type:"image/png"}]});
  files["sw.js"]=guard+`self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('push',e=>{let test=false;try{test=e.data?.json()?.type==='test'}catch{}e.waitUntil(self.registration.showNotification('GoodDiner QA',{body:test?'Notifica di prova GoodDiner.':'Hai un aggiornamento di prova.',icon:'/icons/icon-192.png',tag:test?'qa-test':'qa-update'}))});self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{const url=new URL('/?gd_notifications=1',self.location.origin).href;const cs=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const c of cs)if(c.url===url)return c.focus();return self.clients.openWindow(url)})())});`;
 }
 return files;
}
module.exports={makeOverlay};
