# GoodDiner — DPIA preliminare e decisione di rilascio
26 novembre 2026. Bozza tecnica non approvata, non parere legale. Condivisione reale disabilitata.

## Trattamento e finalità
Valutazioni di comportamenti osservabili legati a visite confermate, consultazione facoltativa da un altro ristorante verificato dopo check-in. Interessati: clienti, titolari, operatori. Dati: identificativo interno, nickname, visita, voto, data, locale, scelta del QR, log accesso. Testi liberi non condivisi. Supabase e Vercel: verificare ruoli contrattuali, DPA, ubicazione, subfornitori e trasferimenti. I dati personali non devono essere usati per finalità estranee, marketing o liste nere.

## Necessità e proporzionalità
Alternativa sempre disponibile: visita senza divulgazione. Nessun punteggio globale, accesso pubblico, ricerca per nome o ammissione automatica. Una lettura entro 5 minuti dalla scansione, schermata per 2 minuti, massimo 30 valutazioni degli ultimi 12 mesi. Solo fonti esplicitamente autorizzate, senza recensioni contestate in attesa o accolte. Revoca semplice per tutte le autorizzazioni precedenti. Non riutilizzare recensioni raccolte con la promessa di visibilità privata. Verificare se una finalità meno invasiva possa conseguire lo stesso risultato.

## Rischi e misure
| Rischio | Iniziale | Misura | Residuo da validare |
|---|---|---|---|
| Esclusione dal servizio, coercizione al QR | Alto | Nessun punteggio globale, alternativa senza condivisione, divieto contrattuale di penalizzazione, segnalazioni e sospensione locali | Alto finché non verificato sul campo |
| Diffamazione, discriminazione, errori | Alto | Visita verificata, una recensione, contestazione e sospensione della divulgazione, testo libero escluso | Medio-alto; serve moderatore e tempi |
| Consultazione non autorizzata | Alto | Licenza, verifica locale, token monouso, RLS, RPC con controllo proprietario, log e revoca | Medio; serve test indipendente |
| Conservazione e riutilizzo esterni | Alto | Minimizzazione, finestra temporale, divieto di copia/riutilizzo, cancellazione programmata da definire | Alto per screenshot e copie esterne |
| Minori o persone vulnerabili | Alto | Limitare condivisione agli adulti con verifica proporzionata da definire; nessuna apertura fino a valutazione | Alto |

## Base giuridica e diritti
Da determinare per ciascuna finalità (art. 6 GDPR). La scelta del QR non prova automaticamente un consenso libero: il locale non deve condizionare il servizio, né esercitare pressioni. Se il consenso è adottato, documentare scelta informata, specifica, revoca e assenza di svantaggi; se si valuta interesse legittimo, documentare necessità e bilanciamento, inclusa opposizione. Informativa artt. 13/14, diritti artt. 15–22, sicurezza art. 32, DPIA art. 35. Valutare art. 36 se resta rischio elevato, prima di iniziare il trattamento. Nessuna dichiarazione di conformità.

## Informativa breve da validare
Il QR normale registra la visita. Il QR facoltativo con condivisione permette al locale verificato di consultare alcune valutazioni precedentemente autorizzate e autorizza la futura valutazione di questa visita a essere inclusa nello storico condivisibile. La scelta non deve condizionare il servizio. Puoi revocare le autorizzazioni dal Profilo, consultare il registro e contestare una recensione. Le informazioni già viste da un locale non possono essere ritirate. Il testo integrale dell'informativa deve identificare titolare, recapiti, basi giuridiche, destinatari, conservazione, trasferimenti e diritti.

## Condizioni prima di aprire
- [ ] Identità e contatto del titolare, ruoli GoodDiner/locali e contratti, responsabili e trasferimenti.
- [ ] Valutazione legale e DPIA approvata dal titolare; consultazione interessati quando appropriata.
- [ ] Informativa completa, termini locali, età e prova di scelta libera. Nessuna penalizzazione per mancata condivisione.
- [ ] Responsabile moderazione, SLA, ricorsi, incidenti, processo per diritti e cancellazione; retention automatica e backup verificati.
- [ ] Collaudo iPhone con account autorizzati e verifica sicurezza indipendente.
- [ ] Se rischio residuo elevato, consultazione preventiva dell'autorità.
- [ ] Solo dopo esito documentato, approvazione esplicita e versione informativa definitiva: attivare i due gate. Fino ad allora anche le recensioni private richiedono la propria validazione prima dell'uso commerciale.

Fonti: https://eur-lex.europa.eu/legal-content/IT/TXT/?uri=CELEX:32016R0679 ; https://www.garanteprivacy.it/valutazione-d-impatto-della-protezione-dei-dati-dpia- ; https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/9058979 ; https://www.edpb.europa.eu/sme/be-compliant/process-personal-data-lawfully_en

## Decisione del titolare — 28 novembre 2026
Confermate tutte le otto regole operative: condivisione volontaria, soli ristoratori verificati, visite effettive, divieto di discriminazione ed esclusione basata sulla reputazione anche manuale, contestazione e revoca, finestra 12 mesi, maggiorenni, assistenza alla gestione delle richieste. L'assistente può preparare istruttorie, verifiche tecniche e bozze; il titolare o un incaricato umano autorizzato decide e risponde agli interessati. Non equivale ad approvazione DPIA né a prova di efficacia delle misure. Restano da validare la proporzionalità, basi giuridiche e trasferimenti, verifica età, retention effettiva, efficacia delle misure e rischio residuo (artt. 35–36 GDPR). Nessuna modifica ai gate.

## Aggiornamento tecnico verificato — 28/11/2026
- Valutazioni in entrambe le direzioni: invio dopo presenza confermata, una per direzione. Recensioni sul cliente in attesa server 24 ore, pubblicazione in job ogni 5 minuti, nessun voto o premio visibile prima della pubblicazione. Recensioni sul locale pubblicate dopo 24 ore con etichetta Ospite verificato, nessun identificativo cliente restituito. Test rollback su pubblicazione, doppioni, isolamento e scadenza superati.
- Recensioni sul cliente cancellate dopo 12 mesi dalla pubblicazione (hold motivati e contestazioni pendenti esclusi); contenuto escluso dalle letture ordinarie dopo scadenza. Solo contatore aggregato positivi scaduti per mantenimento premi e sblocco già acquisito separato. Backup e durata del contatore dopo chiusura da verificare. Cron installato; osservazione del primo run ancora da documentare.
- Operatori: coda contestazioni e segnalazioni, motivazione e decisione umana, verifica età tramite codice DinerPass senza documenti salvati. Il controllo effettivo dell'età e la capacità di moderazione non sono ancora provati sul campo. Checklist assistita, nessun modello AI esterno riceve dati.
- Consultazione QR e prenotazione: verifica rollback su autorizzazione, lettura circoscritta, ritiro, proiezione senza commenti, ritardo e requisito 18+. Nessun gate di produzione attivato. Il test non è una prova della libertà del consenso nel contesto reale.
### Rischio residuo e decisione proposta
Per la condivisione tra locali: gravità alta per possibile esclusione, ritorsione e diffusione di informazioni reputazionali; probabilità non stimabile senza verifiche sul campo. Non abbassare il rischio a medio in assenza di evidenza. Titolare deve approvare la DPIA motivando necessità e proporzionalità, ruoli/accordi, informativa, tempi dei backup e responsabilità umana; se il rischio rimane elevato consultazione preventiva art. 36. Non richiedere nuovamente l'approvazione delle regole prodotto già ricevuta. Fonti: GDPR artt. 5, 6, 7, 13–14, 25, 35–36, https://eur-lex.europa.eu/eli/reg/2016/679/oj/?locale=it e https://www.garanteprivacy.it/valutazione-d-impatto-della-protezione-dei-dati-dpia- .
