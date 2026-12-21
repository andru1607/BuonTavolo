// QA-only preview overlay; never promote. Base commit 299bfe49bd81c33e7d489386b4cb9d71392837e0
// Provide QA publishable key only. No Studio or email deployment.
function makeOverlay(source, config, html, key) {
 const guard=`if(!/^gooddiner(?:-qa)?-[a-z0-9-]+-alexs-projects-6caacd12\\.vercel\\.app$/.test(location.hostname))throw Error('QA_HOST_REQUIRED');\n`;
 function once(s,a,b){if(s.split(a).length!==2)throw Error('unexpected anchor: '+a.slice(0,100));return s.replace(a,b);}
 let js=once(source,"const PROJECT_REF='ixczkhmvbjszgmlqznlk';","const PROJECT_REF='mjyrzssdsxojbbahaome';");
 js=once(js,"const AUTH_RETURN_URL='https://www.gooddiner.it/';","const AUTH_RETURN_URL=location.origin+'/';");
 js=once(js,"const structuredReviewsEnabled=cfg.structuredReviewsEnabled===true; // coordinated server cutover only","const structuredReviewsEnabled=false; // keep unrelated cutover features off in QA\n  const qaReviewCriteriaEnabled=cfg.qaReviewCriteriaEnabled===true;");
 const lines=js.split('\n');let count=0;
 for(let i=0;i<lines.length;i++){
  const l=lines[i];if(l.includes('structuredReviewsEnabled')&&(/let query=sb\.from\(table\)|function reviewForm\(|const reviewFields=|if\(!visit\|\|\(structuredReviewsEnabled|const criteria=structuredReviewsEnabled|!Number\.isInteger\(rating\).*structuredReviewsEnabled|const \{error\}=structuredReviewsEnabled|if\(name==='review'\)/.test(l))){lines[i]=l.replaceAll('structuredReviewsEnabled','qaReviewCriteriaEnabled');count++;}
 }
 if(count!==9)throw Error('unexpected structured review anchors: '+count);
 js=lines.join('\n');
 // No signup, password reset, email preferences or other form writes during this focused test.
 js=once(js,"if(!form?.id)return;ev.preventDefault();if(state.busy)return;","if(!form?.id)return;ev.preventDefault();if(!['signin-form','review-form'].includes(form.id)){toast('Azione non disponibile nel collaudo recensioni.');return;}if(form.id==='signin-form'&&!/^[a-z0-9-]+@gooddiner-qa\\.invalid$/.test(String(form.elements.email.value).trim().toLowerCase())){toast('Usa esclusivamente un account QA.');return;}if(state.busy)return;");
 // Do not allow mock UI to pass for an authenticated run.
 js=once(js,"async function init(){const preview=","async function init(){if(location.search||location.hash)throw Error('QA_QUERY_NOT_ALLOWED');const preview=");
 let cfg=guard+`window.GOODDINER_PUBLIC_CONFIG=${JSON.stringify({supabaseUrl:"https://mjyrzssdsxojbbahaome.supabase.co",supabasePublishableKey:key,registrationEnabled:false,registrationMode:"invite",turnstileSiteKey:"",signupCaptchaRequired:false,personalReviewsEnabled:true,structuredReviewsEnabled:false,qaReviewCriteriaEnabled:true,factualNoShowEnabled:false,mfaSetupEnabled:false,reputationSharingEnabled:false,bookingReputationEnabled:false,rewardsEnabled:false,businessLeadIntakeEnabled:false,businessPrivacyUrl:""})};\n`;
 html=once(html,'<script defer src="/gd-web-analytics.js"></script>','');
 html=once(html,'<link rel="manifest" href="/manifest.webmanifest">','');
 html=once(html,'<body class="gooddiner-app">','<body class="gooddiner-app"><div style="background:#421c39;color:white;text-align:center;padding:8px;font:600 12px system-ui">GOODDINER QA · SOLO ACCOUNT FITTIZI · COLLAUDO RECENSIONI</div>');
 const csp="default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://mjyrzssdsxojbbahaome.supabase.co wss://mjyrzssdsxojbbahaome.supabase.co https://cdn.jsdelivr.net; form-action 'self'; media-src 'self' blob:; worker-src 'self' blob:; upgrade-insecure-requests";
 const vercel=JSON.stringify({version:2,framework:null,headers:[{source:"/(.*)",headers:[{key:"Cache-Control",value:"no-store"},{key:"X-Robots-Tag",value:"noindex, nofollow"},{key:"X-Content-Type-Options",value:"nosniff"},{key:"Referrer-Policy",value:"no-referrer"},{key:"Content-Security-Policy",value:csp}]}]},null,2);
 return {"official.js":guard+js,"config.js":cfg,"index.html":html,"vercel.json":vercel,"robots.txt":"User-agent: *\nDisallow: /\n"};
}
module.exports={makeOverlay};
