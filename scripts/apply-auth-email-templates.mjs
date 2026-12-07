#!/usr/bin/env node
// Run locally with an existing authorized Supabase Management API access token.
// Never put a token in the repository or chat. Only the 26 template fields are updated.
import { readFile } from 'node:fs/promises';
const ref='ixczkhmvbjszgmlqznlk';
const token=process.env.SUPABASE_ACCESS_TOKEN;
const endpoint='https://api.supabase.com/v1/projects/'+ref+'/config/auth';
const payload=JSON.parse(await readFile(new URL('../docs/email/auth-templates.it.json',import.meta.url),'utf8'));
const names=['confirmation','recovery','magic_link','invite','email_change','reauthentication','password_changed_notification','email_changed_notification','phone_changed_notification','identity_linked_notification','identity_unlinked_notification','mfa_factor_enrolled_notification','mfa_factor_unenrolled_notification'];
const keys=names.flatMap(n=>['mailer_subjects_'+n,'mailer_templates_'+n+'_content']);
if(Object.keys(payload).length!==keys.length||keys.some(k=>typeof payload[k]!=='string'||!payload[k].trim()))throw Error('Invalid template payload');
if(!token)throw Error('Set SUPABASE_ACCESS_TOKEN locally; never paste it into chat or commit it.');
const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
async function getConfig(){
  const r=await fetch(endpoint,{headers});
  if(!r.ok)throw Error('Cannot read Auth configuration: HTTP '+r.status);
  const c=await r.json();
  if(keys.some(k=>!(k in c)))throw Error('Project does not expose all expected template fields; no changes made.');
  return c;
}
const before=await getConfig();
if(!process.argv.includes('--apply')){
  console.log('Read-only check passed: '+keys.length+' template fields available for GoodDiner. No changes made.');
}else{
  const {writeFile}=await import('node:fs/promises');
  const backup=Object.fromEntries(keys.map(k=>[k,before[k]]));
  const filename='gooddiner-email-templates-backup-'+Date.now()+'.json';
  await writeFile(filename,JSON.stringify(backup,null,2),{flag:'wx',mode:0o600});
  const response=await fetch(endpoint,{method:'PATCH',headers,body:JSON.stringify(payload)});
  if(!response.ok)throw Error('Template update failed: HTTP '+response.status+'. Backup: '+filename);
  const after=await getConfig();
  const mismatches=keys.filter(k=>after[k]!==payload[k]);
  if(mismatches.length)throw Error('Read-back mismatch for '+mismatches.join(', ')+'; review configuration. Backup: '+filename);
  console.log('Verified '+names.length+' templates. SMTP, notification activation flags and other settings were not included in the update. Backup: '+filename);
}
