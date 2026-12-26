'use strict';
// Draft, pure transactional renderer. No network, transport, configuration, tokens,
// environment or access to a real queue. No transport side effects.
const ORIGIN='https://www.gooddiner.it/';
const FROM=Object.freeze({name:'GoodDiner',address:'info@gooddiner.it'});
const esc=s=>String(s).replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
function renderBusinessMail({kind,code,expiresAt,now,mode='production'}={}){
 if(!['production','qa'].includes(mode))throw Error('Unsupported mail mode');
 const qa=mode==='qa';
 let subject,headline,paragraphs;
 if(kind==='received'){
  if(code!=null)throw Error('Unexpected invitation data');
  subject='GoodDiner · Richiesta di invito ricevuta';
  headline='Abbiamo ricevuto la tua richiesta.';
  paragraphs=['Grazie per il tuo interesse per GoodDiner Business. La richiesta sarà esaminata prima di autorizzare l’accesso al pilota.','Non è stato creato un account ristoratore e non è previsto alcun pagamento. Se non hai inviato la richiesta, puoi ignorare questo messaggio.'];
 }else if(kind==='invite'){
  if(typeof code!=='string'||!/^[a-fA-F0-9]{32}$/.test(code)||typeof expiresAt!=='string'||typeof now!=='number'||!Number.isFinite(now))throw Error('Invalid invitation');
  const end=Date.parse(expiresAt);
  if(!Number.isFinite(end)||end<=now||end-now>7*86400000||new Date(end).toISOString()!==expiresAt)throw Error('Invalid expiration');
  const expires=new Intl.DateTimeFormat('it-IT',{dateStyle:'long',timeStyle:'short',timeZone:'Europe/Rome'}).format(end);
  subject='GoodDiner · Il tuo invito Business';
  headline='Il tuo invito è pronto.';
  paragraphs=['La tua richiesta è stata approvata per proseguire con la registrazione. Completa i dati, conferma l’indirizzo email e attendi la verifica del locale.','Codice di invito monouso: '+code,'Valido fino al '+expires+' (ora italiana). Non condividere il codice.','Il pilota è gratuito e non richiede una carta di pagamento. Se non hai richiesto l’invito, non utilizzarlo.'];
 }else throw Error('Unsupported message kind');
 if(qa){subject='[TEST] '+subject;paragraphs.unshift('Messaggio di collaudo. Nessun account o invito valido in produzione.');}
 const text=[headline,...paragraphs,...(qa?[]:['Apri GoodDiner: '+ORIGIN]),'GoodDiner · Il rispetto è reciproco.'].join('\n\n');
 const html='<!doctype html><html lang="it"><body style="margin:0;background:#faf7f5;color:#421c39;font-family:Arial,sans-serif"><main style="max-width:560px;margin:0 auto;padding:24px"><p style="font-size:22px;font-weight:bold">GoodDiner.</p><h1 style="font-size:26px">'+esc(headline)+'</h1>'+paragraphs.map(x=>'<p style="line-height:1.55">'+esc(x)+'</p>').join('')+(qa?'':'<p><a style="color:#421c39;font-weight:bold" href="'+ORIGIN+'">Apri GoodDiner</a></p>')+'<p style="font-size:13px">Il rispetto è reciproco.</p></main></body></html>';
 return {from:{...FROM},subject,text,html};
}
module.exports={renderBusinessMail};
