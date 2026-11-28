'use strict';
// Only fixed category codes reach the model. Never pass case text, identity, score or identifiers.
const categories={privacy:'possibili dati personali non necessari',discrimination:'possibile discriminazione o ritorsione',accuracy:'contestazione di accuratezza o visita',abuse:'possibili insulti o abusi',reply:'risposta pubblica del locale'};
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json; charset=utf-8');
 if(req.method!=='POST')return res.status(405).json({error:'METHOD'});
 if(req.headers.origin!=='https://buontavolo.vercel.app')return res.status(403).json({error:'ORIGIN'});
 const token=String(req.headers.authorization||'');if(!/^Bearer [A-Za-z0-9._-]{30,4000}$/.test(token))return res.status(401).json({error:'LOGIN'});
 let body=req.body;try{if(typeof body==='string')body=JSON.parse(body);}catch{return res.status(400).json({error:'INPUT'});}
 if(!body||Object.keys(body).length!==1||!Object.hasOwn(categories,body.category))return res.status(400).json({error:'INPUT'});
 const gateway=process.env.VERCEL_OIDC_TOKEN||process.env.AI_GATEWAY_API_KEY;if(!gateway)return res.status(503).json({error:'AI_NOT_CONFIGURED'});
 try{
  const q=await fetch('https://ixczkhmvbjszgmlqznlk.supabase.co/rest/v1/rpc/gooddiner_ai_moderation_quota',{method:'POST',headers:{apikey:'sb_publishable_e0YLlfwOSM1ReX9pjZZuJQ_4TCfqDPm',Authorization:token,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(5000)});
  if(!q.ok)return res.status(403).json({error:'OPERATOR'});
  if(await q.json()!==true)return res.status(429).json({error:'DAILY_LIMIT'});
  const r=await fetch('https://ai-gateway.vercel.sh/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+gateway,'Content-Type':'application/json'},body:JSON.stringify({model:'openai/gpt-4.1-nano',messages:[{role:'system',content:'Scrivi in italiano una checklist di massimo 5 punti per un moderatore umano. Non conosci alcun caso concreto, non decidere, non assegnare punteggi e non inventare fatti. Ricorda diritto di replica, verifica delle prove, minimizzazione, nessuna esclusione dal servizio per reputazione e motivazione documentata. Non fornire pareri legali definitivi.'},{role:'user',content:'Tipo di verifica: '+categories[body.category]}],max_tokens:350,temperature:0.2}),signal:AbortSignal.timeout(20000)});
  if(!r.ok)return res.status(503).json({error:'AI_UNAVAILABLE'});
  const j=await r.json();const guide=j?.choices?.[0]?.message?.content;if(typeof guide!=='string'||!guide.trim())return res.status(503).json({error:'AI_UNAVAILABLE'});
  return res.status(200).json({guide:guide.slice(0,3500)});
 }catch{return res.status(503).json({error:'UNAVAILABLE'});}
};
