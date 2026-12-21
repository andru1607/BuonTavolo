// Isolated QA DinerPass preview, base 299bfe49bd81c33e7d489386b4cb9d71392837e0. Never promote.
function makeOverlay(source,html,key){
 function once(s,a,b){if(s.split(a).length!==2)throw Error('Unexpected anchor '+a.slice(0,100));return s.replace(a,b);}
 const guard="if(!/^gooddiner(?:-qa)?-[a-z0-9-]+-alexs-projects-6caacd12\\.vercel\\.app$/.test(location.hostname))throw Error('QA_HOST_REQUIRED');\n";
 let js=once(source,"const PROJECT_REF='ixczkhmvbjszgmlqznlk';","const PROJECT_REF='mjyrzssdsxojbbahaome';");
 js=once(js,"const AUTH_RETURN_URL='https://www.gooddiner.it/';","const AUTH_RETURN_URL=location.origin+'/';");
 js=once(js,"async function init(){const preview=","async function init(){if(location.search||location.hash)throw Error('QA_QUERY_NOT_ALLOWED');const preview=");
 js=once(js,"async function action(name,el){","async function action(name,el){if(!['signin','signout','home','pass','merchant','visits','profile','tools','scanner','start-camera','close-scanner','issue-qr','copy-qr-token','retry','reload','privacy','terms','collection-open','collection-select'].includes(name)){toast('Azione non disponibile nel collaudo DinerPass.');return;}");
 js=once(js,"if(!form?.id)return;ev.preventDefault();if(state.busy)return;","if(!form?.id)return;ev.preventDefault();if(!['signin-form','scan-form'].includes(form.id)){toast('Azione non disponibile nel collaudo DinerPass.');return;}if(form.id==='signin-form'&&!/^(customer-a|merchant-b)@gooddiner-qa\\.invalid$/.test(String(form.elements.email.value).trim().toLowerCase())){toast('Usa gli account QA dedicati.');return;}if(state.busy)return;");
 const cfg={supabaseUrl:'https://mjyrzssdsxojbbahaome.supabase.co',supabasePublishableKey:key,registrationEnabled:false,registrationMode:'invite',turnstileSiteKey:'',signupCaptchaRequired:false,personalReviewsEnabled:false,structuredReviewsEnabled:false,factualNoShowEnabled:false,mfaSetupEnabled:false,reputationSharingEnabled:false,bookingReputationEnabled:false,rewardsEnabled:false,businessLeadIntakeEnabled:false,businessPrivacyUrl:''};
 html=once(html,'<script defer src="/gd-web-analytics.js"></script>','');
 html=once(html,'<link rel="manifest" href="/manifest.webmanifest">','');
 html=once(html,'<script src="/install.js" defer></script>','');
 html=once(html,'<body class="gooddiner-app">','<body class="gooddiner-app"><div style="background:#421c39;color:white;text-align:center;padding:8px;font:600 12px system-ui">GOODDINER QA · SOLO ACCOUNT FITTIZI · COLLAUDO DINERPASS</div>');
 const csp="default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://mjyrzssdsxojbbahaome.supabase.co wss://mjyrzssdsxojbbahaome.supabase.co https://cdn.jsdelivr.net; form-action 'self'; media-src 'self' blob:; worker-src 'self' blob:; upgrade-insecure-requests";
 const vercel=JSON.stringify({version:2,framework:null,headers:[{source:"/(.*)",headers:[{key:"Cache-Control",value:"no-store"},{key:"X-Robots-Tag",value:"noindex, nofollow"},{key:"X-Content-Type-Options",value:"nosniff"},{key:"Referrer-Policy",value:"no-referrer"},{key:"Content-Security-Policy",value:csp}]}]},null,2);
 return {"official.js":guard+js,"config.js":guard+"window.GOODDINER_PUBLIC_CONFIG="+JSON.stringify(cfg)+";\n","index.html":html,"vercel.json":vercel,"robots.txt":"User-agent: *\nDisallow: /\n"};
}
module.exports={makeOverlay};
