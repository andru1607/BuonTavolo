// Dedicated operator push delivery. No new scheduler or automatic enablement.
// Reuses the existing vault-backed VAPID pair, never exposes it to the browser.
import * as webpush from "jsr:@negrel/webpush@0.5.0";
const projectUrl=Deno.env.get("SUPABASE_URL")||"";
// The dedicated QA database may use its runtime project URL without a custom secret.
// Production still requires the explicit project reference.
const ref=Deno.env.get("GOODDINER_STUDIO_PUSH_PROJECT_REF")||(projectUrl==="https://mjyrzssdsxojbbahaome.supabase.co"?"mjyrzssdsxojbbahaome":"");
const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const ready=["ixczkhmvbjszgmlqznlk","mjyrzssdsxojbbahaome"].includes(ref)&&projectUrl==="https://"+ref+".supabase.co"&&Boolean(serviceKey);
const allowed=(s:string)=>{try{const u=new URL(s);return u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&!u.hash&&(["fcm.googleapis.com","updates.push.services.mozilla.com","web.push.apple.com"].includes(u.hostname)||/^[a-z0-9-]+\.push\.apple\.com$/.test(u.hostname));}catch{return false;}};
async function rpc(name:string,data:Record<string,unknown>){const res=await fetch(projectUrl+"/rest/v1/rpc/"+name,{method:"POST",headers:{apikey:serviceKey,Authorization:"Bearer "+serviceKey,"Content-Type":"application/json"},body:JSON.stringify(data)});if(!res.ok)throw Error("RPC "+res.status);return res.json();}
Deno.serve(async req=>{
 const token=req.headers.get("x-gooddiner-worker")||"";
 if(!ready||req.method!=="POST"||!/^[a-f0-9]{64}$/.test(token))return new Response("Forbidden",{status:403});
 try{
  const jobs=await rpc("gooddiner_studio_push_claim",{p_token:token});
  if(!Array.isArray(jobs))throw Error("Invalid queue");
  if(jobs.length===0)return Response.json({ok:true,claimed:0,sent:0,failed:0});
  const cfg=await rpc("gooddiner_push_worker_config",{p_token:token});
  if(!cfg.keys)throw Error("VAPID unavailable");
  const vapidKeys=await webpush.importVapidKeys(cfg.keys);
  const app=await webpush.ApplicationServer.new({contactInformation:"https://www.gooddiner.it/",vapidKeys});
  let sent=0,failed=0;
  await Promise.all(jobs.map(async(j:{id:string;lease:string;endpoint:string;p256dh:string;auth:string;test:boolean})=>{
   let outcome="retry";
   try{if(!allowed(j.endpoint)){outcome="gone";}else{const sub=app.subscribe({endpoint:j.endpoint,keys:{p256dh:j.p256dh,auth:j.auth}});await sub.pushTextMessage(JSON.stringify({type:j.test?"studio-test":"studio-activity"}),{ttl:300});outcome="sent";sent++;}}
   catch(e){const status=e instanceof webpush.PushMessageError?e.response.status:0;outcome=status===404||status===410?"gone":"retry";failed++;}
   if(await rpc("gooddiner_studio_push_ack",{p_token:token,p_id:j.id,p_lease:j.lease,p_result:outcome})!==true)throw Error("Ack failed");
  }));
  return Response.json({ok:true,claimed:jobs.length,sent,failed});
 }catch{return Response.json({ok:false},{status:503});}
});
