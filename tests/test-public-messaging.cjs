'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const pages=['index.html','scopri.html','business.html','official.js'].map(read);
for(const page of pages)assert.match(page,/Il rispetto(?:<br><em>)? è reciproco|Il rispetto<br><em>è reciproco/);
for(const page of pages.slice(1,3)){
 assert.match(page,/costo per coperto generato tramite GoodDiner/);
 assert.match(page,/condizioni saranno definiti e comunicati prima di qualsiasi attivazione a pagamento/);
 assert.match(page,/pilota/i);
 assert.doesNotMatch(page,/Zero abbonamenti\. Zero commissioni\./);
 assert.match(page,/consultazione tra (?:locali|ristoranti) è disattivata/);
}
assert.match(pages[2],/QR dedicato al tuo locale/);
assert.match(pages[2],/personale conferma/);
assert.match(pages[2],/PILOTA GRATUITO SU APPROVAZIONE/);
assert.match(pages[2],/QR personale del DinerPass, valido 90 secondi/);
assert.match(pages[2],/Il cliente scansiona il QR del locale/);
assert.match(pages[2],/La scansione del QR del locale, da sola, non registra una visita/);
assert.match(pages[2],/dove disponibile, scansionare il QR del locale/);
assert.doesNotMatch(pages[2],/ACCESSO GRATUITO SU APPROVAZIONE/);
assert.match(pages[2],/non garantiscono assenza di disdette o no-show/);
assert.match(pages[2],/nuovo sistema a tre criteri è in validazione/);
assert.match(pages[1],/programma premi è in revisione/);
assert.match(pages[3],/costo per coperto generato tramite GoodDiner/);
assert.match(read('account.html'),/IL RISPETTO È RECIPROCO/);
console.log('PASS public messaging: official slogan, pilot pricing, QR kit, reciprocal reviews, no guaranteed outcomes');
