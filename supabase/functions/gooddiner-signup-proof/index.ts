import {createClient} from 'npm:@supabase/supabase-js@2.119.1';
import {signupProofHandler} from './handler.mjs';
const url=Deno.env.get('SUPABASE_URL')||'';
let key='';
try{key=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||'';}catch{}
const secret=Deno.env.get('GOODDINER_SIGNUP_TURNSTILE_SECRET')||'';
const admin=url==='https://ixczkhmvbjszgmlqznlk.supabase.co'&&key?
  createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}):null;
Deno.serve(signupProofHandler({secret:admin?secret:'',issue:async(email:string,hash:string)=>{
  if(!admin)throw Error('not ready');
  const {data,error}=await admin.rpc('gd_issue_signup_receipt',{p_email:email,p_challenge_hash:hash});
  if(error)throw Error('proof unavailable');
  return data;
}}));
