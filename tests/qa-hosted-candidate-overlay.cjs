'use strict';
// Reproducible private hosted QA overlay. Never use as a production build.
// Pass only the QA publishable key at deployment time; never store the key here.
function makeOverlay(source,html,key,commit){
 if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)||!/^[a-f0-9]{40}$/.test(commit))throw Error('QA_KEY_OR_SHA_INVALID');
 const qa='mjyrzssdsxojbbahaome';
 const guard="if(!/^gooddiner(?:-qa)?-[a-z0-9-]+-alexs-projects-6caacd12\\.vercel\\.app$/.test(location.hostname))throw Error('QA_HOST_REQUIRED');\n";
 const once=(s,a,b)=>{if(s.split(a).length!==2)throw Error('Unexpected overlay anchor: '+a.slice(0,100));return s.replace(a,b);};
 let js=once(source,"const PROJECT_REF='ixczkhmvbjszgmlqznlk';","const PROJECT_REF='"+qa+"';");
 js=once(js,"const AUTH_RETURN_URL='https://www.gooddiner.it/';","const AUTH_RETURN_URL=location.origin+'/';");
 // Restrict authenticated login to the existing synthetic QA suffix. No signup,
 // password/reset/recovery flows or MFA enrollment on this preview.
 js=once(js,"if(!form?.id)return;ev.preventDefault();if(state.busy)return;","if(!form?.id)return;ev.preventDefault();if(/signup|resend|reset|recovery|password/i.test(form.id)){toast('Azione non disponibile in QA.');return;}if(form.id==='signin-form'&&!/^[a-z0-9-]+@gooddiner-qa\\.invalid$/.test(String(form.elements.email.value).trim().toLowerCase())){toast('Usa esclusivamente un account QA.');return;}if(state.busy)return;");
 js=once(js,"async function init(){const preview=","async function init(){if(location.search||location.hash)throw Error('QA_QUERY_NOT_ALLOWED');const preview=");
 if(!js.includes('const welcomeReleaseGate=false;'))throw Error('QA_WELCOME_GATE_CHANGED');
 html=once(html,'<script defer src="/gd-web-analytics.js"></script>','');
 html=once(html,'<link rel="manifest" href="/manifest.webmanifest">','');
 html=once(html,'<link rel="stylesheet" href="/install.css">','');
 html=once(html,'<script src="/install.js" defer></script>','');
 html=once(html,'<body class="gooddiner-app">','<body class="gooddiner-app"><div style="background:#421c39;color:white;text-align:center;padding:8px;font:600 12px system-ui">GOODDINER QA · SOLO ACCOUNT FITTIZI · '+commit.slice(0,8)+'</div>');
 const config={supabaseUrl:'https://'+qa+'.supabase.co',supabasePublishableKey:key,registrationEnabled:false,registrationMode:'invite',turnstileSiteKey:'',signupCaptchaRequired:false,personalReviewsEnabled:true,structuredReviewsEnabled:true,factualNoShowEnabled:false,mfaSetupEnabled:false,reputationSharingEnabled:false,bookingReputationEnabled:false,rewardsEnabled:false,businessLeadIntakeEnabled:false,businessPrivacyUrl:''};
 const csp="default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://"+qa+".supabase.co wss://"+qa+".supabase.co https://cdn.jsdelivr.net; form-action 'self'; media-src 'self' blob:; worker-src 'self' blob:; upgrade-insecure-requests";
 const vercel=JSON.stringify({version:2,framework:null,headers:[{source:"/(.*)",headers:[{key:"Cache-Control",value:"no-store"},{key:"X-Robots-Tag",value:"noindex, nofollow"},{key:"X-Content-Type-Options",value:"nosniff"},{key:"Referrer-Policy",value:"no-referrer"},{key:"Content-Security-Policy",value:csp}]}]},null,2);
 return {"official.js":guard+js,"config.js":guard+"window.GOODDINER_PUBLIC_CONFIG="+JSON.stringify(config)+";\n","index.html":html,"vercel.json":vercel,"robots.txt":"User-agent: *\nDisallow: /\n","qa-build.json":JSON.stringify({sourceCommit:commit,environment:"hosted-qa",features:"structured reviews; rewards and sharing disabled"})};
}
module.exports={makeOverlay};
