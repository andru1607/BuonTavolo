/* Candidate only; not a deployed route. A trusted codec and DB pool are mandatory. */
'use strict';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPS=Object.freeze({put:'photo_put',remove:'photo_remove',grant:'photo_grant_visit',revoke:'photo_revoke_visit',self:'photo_read_self',visit:'photo_read_visit'});
const VISIT=new Set(['grant','revoke','visit']),READ=new Set(['self','visit']),LIMIT=200000;
const err=status=>Object.assign(new Error('Photo request rejected'),{status});
const validId=x=>typeof x==='string'&&UUID.test(x);
function jpegEnvelope(b){return b instanceof Uint8Array&&b.length>=5&&b.length<=LIMIT&&b[0]===255&&b[1]===216&&b[2]===255&&b[b.length-2]===255&&b[b.length-1]===217;}
function makeSqlAdapter(pool){
 if(!pool||typeof pool.query!=='function')throw Error('Trusted database pool required');
 const query=async(name,args)=>{const marks=args.map((_,i)=>'$'+(i+1)).join(',');const result=await pool.query({text:'select gd_private.'+name+'('+marks+') as value',values:args});if(!Array.isArray(result.rows)||result.rows.length!==1)throw Error('Invalid DB result');return result.rows[0].value;};
 return {take:(id,sid,write)=>query('photo_rate_take',[id,sid,write]),call:(op,id,sid,arg)=>{if(!Object.hasOwn(OPS,op))throw Error('Unknown operation');return query(OPS[op],op==='grant'?[id,sid,arg.visit_id,arg.revision]:op==='put'||VISIT.has(op)?[id,sid,arg]:[id,sid]);}};
}
function makeAuthVerifier({supabaseOrigin,publishableKey,fetchImpl=fetch,now=()=>Date.now()}){
 const origin=new URL(supabaseOrigin);
 if(origin.protocol!=='https:'||!/^[a-z0-9]+\.supabase\.co$/.test(origin.hostname)||origin.origin!==supabaseOrigin||typeof publishableKey!=='string'||!publishableKey.startsWith('sb_publishable_'))throw Error('Exact Supabase project and public key required');
 return async function verify(token){
  if(typeof token!=='string'||token.length>8192||!/^[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+\.[-_A-Za-z0-9]+$/.test(token))return null;
  let res;
  try{res=await fetchImpl(origin.origin+'/auth/v1/user',{method:'GET',headers:{apikey:publishableKey,Authorization:'Bearer '+token},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});}catch{throw err(503);}
  if(res.status===401||res.status===403)return null;
  if(!res.ok)throw err(503);
  // Parse claims only after the project's Auth endpoint verifies the exact token.
  try{
   const user=await res.json(),claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
   if(!validId(user.id)||claims.sub!==user.id||!validId(claims.session_id)||claims.iss!==origin.origin+'/auth/v1'||claims.role!=='authenticated'||claims.aud!=='authenticated'||!Number.isFinite(claims.exp)||claims.exp<=now()/1000||user.is_anonymous===true||!user.email_confirmed_at)return null;
   return {id:user.id,session:claims.session_id};
  }catch{return null;}
 };
}
async function boundedBody(req,max){
 const header=req.headers.get('content-length');
 if(header!==null&&(!/^\d+$/.test(header)||Number(header)>max))throw err(413);
 if(!req.body)return new Uint8Array();
 const reader=req.body.getReader(),parts=[];let total=0,timer;
 try{
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(err(408)),5000);});
  for(;;){const {done,value}=await Promise.race([reader.read(),deadline]);if(done)break;total+=value.byteLength;if(total>max)throw err(413);parts.push(value);}
  if(header!==null&&Number(header)!==total)throw err(400);
  const bytes=new Uint8Array(total);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength;}return bytes;
 }catch(e){void reader.cancel().catch(()=>{});throw e;}finally{clearTimeout(timer);try{reader.releaseLock();}catch{}}
}
function response(status,body=null,type='application/json'){
 return new Response(body,{status,headers:{'Content-Type':type,'Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'",'Referrer-Policy':'no-referrer'}});
}
function makePhotoGateway({appOrigin,verify,db,reencode}){
 if(new URL(appOrigin).origin!==appOrigin||!appOrigin.startsWith('https://')||typeof verify!=='function'||typeof db?.take!=='function'||typeof db?.call!=='function'||typeof reencode!=='function')throw Error('Incomplete trusted photo gateway');
 return async function handle(req,op){
  try{
   if(!Object.hasOwn(OPS,op))throw err(404);
   if(req.method!=='POST')throw err(405);
   const url=new URL(req.url);
   if(url.origin!==appOrigin||url.pathname!=='/api/profile-photo/'+op||url.search||req.headers.get('origin')!==appOrigin)throw err(403);
   const auth=req.headers.get('authorization')||'';
   if(!/^Bearer [A-Za-z0-9._-]{1,8192}$/.test(auth))throw err(401);
   const identity=await verify(auth.slice(7));
   if(!validId(identity?.id)||!validId(identity?.session))throw err(401);
   if(await db.take(identity.id,identity.session,!READ.has(op))!==true)throw err(429);
   let arg;
   if(op==='put'){
    if(req.headers.get('content-type')!=='image/jpeg')throw err(415);
    const input=await boundedBody(req,LIMIT);
    if(!jpegEnvelope(input))throw err(422);
    // Production codec must fully decode, bound pixels/time, strip metadata and re-encode.
    // No pass-through fallback. This candidate MUST NOT be deployed before that gate.
    arg=await reencode(input);
    if(!jpegEnvelope(arg))throw err(422);
    arg=Buffer.from(arg);
   }else if(VISIT.has(op)){
    if(req.headers.get('content-type')!=='application/json')throw err(415);
    let data;try{data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await boundedBody(req,256)));}catch(e){if(e.status)throw e;throw err(400);}
    if(!data||Object.keys(data).length!==(op==='grant'?2:1)||!validId(data.visit_id)||(op==='grant'&&!validId(data.revision)))throw err(400);arg=op==='grant'?{visit_id:data.visit_id,revision:data.revision}:data.visit_id;
   }else{if((await boundedBody(req,0)).length)throw err(400);}
   const result=await db.call(op,identity.id,identity.session,arg);
   if(READ.has(op)){if(result===null)return response(404);if(!jpegEnvelope(result))throw err(503);return response(200,result,'image/jpeg');}
   if(op==='put'){if(!validId(result))throw err(503);return response(200,JSON.stringify({revision:result}));}
   if(result!==true)throw err(403);
   return response(204);
  }catch(e){const status=[400,401,403,404,405,408,413,415,422,429,503].includes(e?.status)?e.status:e?.message==='PHOTO_DENIED'?403:e?.message==='PHOTO_INVALID'?422:503;return response(status);}
 };
}
module.exports={makeSqlAdapter,makeAuthVerifier,makePhotoGateway,jpegEnvelope};
