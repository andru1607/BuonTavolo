// Read-only provider health check. No recipient data or campaign sending.
const domain="gooddiner.com";
const sender="aggiornamenti@gooddiner.com";
const headers={"Content-Type":"application/json","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"METHOD"},405);
 const token=req.headers.get("Authorization");
 if(!token?.startsWith("Bearer "))return reply({error:"UNAUTHORIZED"},401);
 try{
  const auth=await fetch(Deno.env.get("SUPABASE_URL")+"/rest/v1/rpc/gooddiner_email_campaigns",{method:"POST",headers:{"Authorization":token,"apikey":Deno.env.get("SUPABASE_ANON_KEY")||"","Content-Type":"application/json"},body:JSON.stringify({p_action:"preview",p_payload:{category:"news",audience:"all"}}),signal:AbortSignal.timeout(10000)});
  if(!auth.ok)return reply({error:"OPERATOR_ONLY"},403);
  const key=Deno.env.get("BREVO_API_KEY")?.trim();
  if(!key)return reply({configured:false,domain_authenticated:false,sender_verified:false,transport_ready:false,mass_sending_enabled:false});
  const get=async(path:string)=>{
   const res=await fetch("https://api.brevo.com/v3/"+path,{headers:{"api-key":key,"Accept":"application/json"},signal:AbortSignal.timeout(10000),redirect:"error"});
   return {ok:res.ok,status:res.status,data:res.ok?await res.json():null};
  };
  const [d,s]=await Promise.all([get("senders/domains/"+domain),get("senders")]);
  const domainOK=d.ok&&d.data?.domain===domain&&d.data?.authenticated===true&&d.data?.verified===true;
  const senderOK=s.ok&&Array.isArray(s.data?.senders)&&s.data.senders.some((x:{email?:string,active?:boolean})=>x.email?.toLowerCase()===sender&&x.active===true);
  return reply({configured:true,domain_authenticated:domainOK,sender_verified:senderOK,provider_check_ok:d.ok&&s.ok,domain_check_status:d.status,sender_check_status:s.status,transport_ready:domainOK&&senderOK,mass_sending_enabled:false});
 }catch{return reply({error:"PROVIDER_CHECK_UNAVAILABLE"},503);}
});