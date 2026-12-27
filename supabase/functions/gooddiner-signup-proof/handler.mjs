// Stateless proof issuer. No passwords, no account creation, no raw-token logs.
const ORIGIN='https://www.gooddiner.it';
const VERIFY='https://challenges.cloudflare.com/turnstile/v0/siteverify';
const headers={'Content-Type':'application/json;charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const cors={'Access-Control-Allow-Origin':ORIGIN,'Vary':'Origin','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'apikey, content-type'};
function respond(status,payload,allowed=true){return new Response(JSON.stringify(payload),{status,headers:{...headers,...(allowed?cors:{})}});}
async function limitedBody(req){
  if(!req.body)throw Error('body');
  const reader=req.body.getReader(), chunks=[];let total=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>4096){await reader.cancel();throw Error('size');}chunks.push(value);}}
  finally{reader.releaseLock();}
  const all=new Uint8Array(total);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.length;}
  return JSON.parse(new TextDecoder().decode(all));
}
export function signupProofHandler({secret,issue,fetcher=fetch,now=Date.now}){
  return async req=>{
    if(req.headers.get('origin')!==ORIGIN)return respond(403,{error:'Origine non autorizzata'},false);
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
    if(req.method!=='POST')return respond(405,{error:'Metodo non disponibile'});
    if(!secret||typeof issue!=='function')return respond(503,{error:'Verifica non disponibile'});
    if((req.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()!=='application/json')return respond(415,{error:'Formato non supportato'});
    let payload;
    try{payload=await limitedBody(req);}catch{return respond(400,{error:'Richiesta non valida'});}
    if(!payload||Array.isArray(payload)||Object.keys(payload).length!==2||typeof payload.email!=='string'||typeof payload.captcha_token!=='string')return respond(400,{error:'Richiesta non valida'});
    const email=payload.email.trim().toLowerCase(), token=payload.captcha_token;
    if(email.length<5||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||token.length<10||token.length>2048)return respond(400,{error:'Richiesta non valida'});
    try{
      const answer=await fetcher(VERIFY,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret,response:token}),redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(5000)});
      if(!answer.ok)return respond(503,{error:'Verifica non disponibile'});
      const verdict=await answer.json(), time=Date.parse(verdict?.challenge_ts), checkedAt=now();
      if(verdict?.success!==true||verdict.hostname!=='www.gooddiner.it'||verdict.action!=='signup'||!Number.isFinite(time)||checkedAt-time>=300000||time>checkedAt+10000)
        return respond(403,{error:'Verifica non riuscita'});
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
      const hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
      const receipt=await issue(email,hash);
      if(typeof receipt!=='string'||!/^[a-f0-9]{64}$/.test(receipt))return respond(503,{error:'Verifica non disponibile'});
      return respond(200,{receipt});
    }catch{return respond(503,{error:'Verifica non disponibile'});}
  };
}
