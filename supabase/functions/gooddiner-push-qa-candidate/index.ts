import * as webpush from "jsr:@negrel/webpush@0.5.0";
const projectUrl=Deno.env.get("SUPABASE_URL")!;
const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const allowed=(s:string)=>{try{const u=new URL(s);return u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&!u.hash&&(/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com)$/.test(u.hostname));}catch{return false;}};
async function rpc(name:string,data:Record<string,unknown>){const res=await fetch(projectUrl+"/rest/v1/rpc/"+name,{method:"POST",headers:{apikey:serviceKey,Authorization:"Bearer "+serviceKey,"Content-Type":"application/json"},body:JSON.stringify(data)});if(!res.ok)throw new Error("RPC "+res.status);return res.json();}
Deno.serve(async(req)=>{
 if(projectUrl!=='https://mjyrzssdsxojbbahaome.supabase.co')return new Response('QA only',{status:403});
 const token=req.headers.get("x-gooddiner-worker")||"";
 if(req.method!=="POST"||!/^[a-f0-9]{64}$/.test(token))return new Response("Forbidden",{status:403});
 try{
  if(await rpc("gooddiner_push_worker_begin_qa",{p_token:token})!==true)return new Response("Forbidden",{status:403});
  let cfg=await rpc("gooddiner_push_worker_config",{p_token:token});
  if(!cfg.keys){
   const generated=await webpush.generateVapidKeys({extractable:true});
   cfg=await rpc("gooddiner_push_worker_config",{p_token:token,p_public:await webpush.exportApplicationServerKey(generated),p_keys:await webpush.exportVapidKeys(generated)});
  }
  const vapidKeys=await webpush.importVapidKeys(cfg.keys);
  const app=await webpush.ApplicationServer.new({contactInformation:"https://www.gooddiner.it/",vapidKeys});
  const jobs=await rpc("gooddiner_push_worker_claim",{p_token:token});
  let sent=0,failed=0;const failureStatuses:Record<string,number>={};
  await Promise.all(jobs.map(async(j: {id:string;lease:string;endpoint:string;p256dh:string;auth:string;keys:string[]})=>{
   let outcome="retry";
   try{if(!allowed(j.endpoint)){outcome="gone";}else{const sub=app.subscribe({endpoint:j.endpoint,keys:{p256dh:j.p256dh,auth:j.auth}});await sub.pushTextMessage(JSON.stringify({type:j.keys.some(k=>k.startsWith("test:"))?"test":"activity"}),{ttl:300});outcome="sent";sent++;}}
   catch(e){const status=e instanceof webpush.PushMessageError?e.response.status:0;outcome=status===404||status===410?"gone":"retry";failed++;const key=String(status||0);failureStatuses[key]=(failureStatuses[key]||0)+1;console.warn("GoodDiner push failed",JSON.stringify({provider: new URL(j.endpoint).hostname.endsWith(".apple.com")?"apple":new URL(j.endpoint).hostname==="fcm.googleapis.com"?"google":"mozilla",status}));}
   await rpc("gooddiner_push_worker_ack",{p_token:token,p_id:j.id,p_lease:j.lease,p_keys:j.keys,p_result:outcome});
  }));
  return Response.json({ok:true,claimed:jobs.length,sent,failed,failureStatuses});
 }catch{return Response.json({ok:false},{status:503});}
});
