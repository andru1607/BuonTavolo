'use strict';
const base='https://www.gooddiner.it/';
const titles={
 pending:['Richiesta ricevuta','La richiesta è in attesa di conferma da parte del ristorante.'],
 confirmed:['Prenotazione confermata','La tua prenotazione è confermata. Ti aspettiamo!'],
 modified:['Prenotazione modificata','I dettagli della prenotazione sono stati aggiornati.'],
 cancelled:['Prenotazione annullata','La prenotazione è stata annullata.'],
 rejected:['Prenotazione non accettata','Il ristorante non ha potuto accettare la richiesta.'],
 expired:['Richiesta scaduta','La richiesta è scaduta senza conferma.'],
 reminder:['Promemoria prenotazione','Ti ricordiamo la tua prossima prenotazione.']
};
const merchant={
 pending:['Nuova richiesta di prenotazione','Una richiesta attende la tua conferma in GoodDiner.'],
 confirmed:['Nuova prenotazione confermata','Una prenotazione online è confermata.'],
 modified:['Prenotazione modificata','Controlla i nuovi dettagli nella tua agenda.'],
 cancelled:['Prenotazione annullata','Una prenotazione è stata annullata.'],
 rejected:['Prenotazione non accettata','Una richiesta è stata rifiutata.'],
 expired:['Richiesta scaduta','Una richiesta è scaduta senza conferma.']
};
const escapeHTML=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function renderBookingEmail(event,options={}){
 if(!event||!['customer','merchant'].includes(event.audience)||!Object.hasOwn(event.audience==='merchant'?merchant:titles,event.kind))throw Error('Unsupported event');
 // Require an explicit timestamp with timezone; null/empty or local-time values must not silently become 1970 or use the host timezone.
 if(typeof event.starts_at!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(event.starts_at))throw Error('Invalid booking timestamp');
 const when=new Date(event.starts_at);
 if(!Number.isFinite(when.getTime())||!Number.isInteger(event.party)||event.party<1||event.party>30||typeof event.restaurant!=='string'||!event.restaurant.trim())throw Error('Invalid booking details');
 const [title,copy]=(event.audience==='merchant'?merchant:titles)[event.kind];
 const date=new Intl.DateTimeFormat('it-IT',{dateStyle:'full',timeStyle:'short',timeZone:'Europe/Rome'}).format(when);
 const pending=event.kind==='modified'&&event.booking_status==='pending'?' La modifica è in attesa di conferma.':'';
 const details=event.restaurant+' · '+date+' · '+event.party+' '+(event.party===1?'persona':'persone');
 const action=event.audience==='merchant'?'Apri agenda':'Apri prenotazione';
 const isQA=options.qaOrigin!==undefined;
 const home=isQA?options.qaOrigin+'/booking-mail-qa.html':base;
 if(isQA&&!/^https:\/\/[a-z0-9][a-z0-9-]*\.vercel\.app$/.test(options.qaOrigin))throw Error('Invalid QA origin');
 if(event.audience==='merchant'&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(event.restaurant_id||''))throw Error('Missing booking venue');
 if(event.audience==='customer'&&!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(event.booking_id||''))throw Error('Missing booking ID');
 const agenda=new URL(home);
 if(event.audience==='merchant'){agenda.searchParams.set('gd_booking_agenda','1');agenda.searchParams.set('gd_venue',event.restaurant_id);}else{agenda.searchParams.set('gd_booking_id',event.booking_id.toLowerCase());}
 const actionURL=agenda.href;
 const logo=isQA?'cid:gooddiner-booking-qa-logo':base+'icons/icon-180.png';
 const footer=isQA?'Ambiente di prova · <a href="'+escapeHTML(home)+'">GoodDiner QA</a>':'Assistenza: <a href="mailto:assistenza@gooddiner.it">assistenza@gooddiner.it</a><br><a href="'+base+'">gooddiner.it</a> · GoodDiner';
 const text=title+'\n\n'+copy+pending+'\n'+details+'\n\n'+action+': '+actionURL+(isQA?'\nAmbiente di prova: '+home:'\nAssistenza: assistenza@gooddiner.it');
 const html='<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#f5f0f7;color:#29232d;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #e8dfeb;border-radius:16px"><tr><td align="center" bgcolor="#421c39" style="padding:24px;color:#fff;border-radius:15px 15px 0 0"><img src="'+logo+'" width="52" height="52" alt="" style="display:block;margin:0 auto 10px"><strong style="font-size:26px">GoodDiner.</strong></td></tr><tr><td style="padding:26px 22px"><p style="font-size:12px;letter-spacing:1px;color:#785b7d;font-weight:bold">LE TUE PRENOTAZIONI</p><h1 style="font-size:25px;line-height:32px;color:#421c39">'+escapeHTML(title)+'</h1><p style="font-size:16px;line-height:26px">'+escapeHTML(copy+pending)+'</p><div style="background:#f5f0f7;padding:18px;border-radius:12px;line-height:26px"><strong>'+escapeHTML(event.restaurant)+'</strong><br>'+escapeHTML(date)+'<br>'+event.party+' '+(event.party===1?'persona':'persone')+'</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:24px 0"><tr><td bgcolor="#421c39" align="center" style="border-radius:10px"><a href="'+escapeHTML(actionURL)+'" style="display:block;padding:15px;color:white;font-weight:bold;text-decoration:none">'+action+'</a></td></tr></table><p style="font-size:13px;color:#62566a;line-height:21px">Per aggiornamenti, verifica lo stato nell’app. Non rispondere a questa email automatica.</p></td></tr><tr><td style="padding:18px 22px;background:#faf7fb;font-size:13px;line-height:22px;color:#62566a">'+footer+'</td></tr></table></td></tr></table></body></html>';
 return {subject:title+' | GoodDiner',html,text};
}
module.exports={renderBookingEmail};
