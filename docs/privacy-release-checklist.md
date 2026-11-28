# GoodDiner — Checklist di rilascio privacy (28/11/2026)
Stato: bozza per revisione, non autorizzazione. Stripe escluso.
- [x] Titolare e recapito email pubblico confermati: Alexandru Tutuianu, alexandrut04@gmail.com; nessun indirizzo privato pubblicato.
- [ ] Verificare se occorre DPO e se sono necessari ulteriori recapiti per obblighi commerciali distinti.
- [ ] Definire ruoli dei locali, accordi, finalità e basi giuridiche; verificare DPA, subfornitori, trasferimenti.
- [ ] Approvare DPIA prima del trattamento ad alto rischio; valutare consultazione preventiva art. 36 se permane rischio elevato. Includere scoring, discriminazione, minori, coercizione, copie esterne, contestazioni, Rewards.
- [x] Regole operative di prodotto confermate dal titolare il 28/11/2026: consenso volontario, soli locali verificati e visite effettive, divieto di discriminazione/esclusione reputazionale, revoca e contestazione, visibilità 12 mesi, maggiorenni, assistenza alla moderazione.
- [ ] Attuare regole nei contratti dei locali, verifica proporzionata della maggiore età, sospensione per abuso, revisione umana effettiva; nessuna delega giuridica a un assistente AI.
- [ ] Approvare tempi di conservazione per ciascuna categoria, implementare job verificati, gestione backup e compatibilità dei traguardi; testare diritti e revoca.
- [ ] Designare operatore assistenza/moderazione, recapito, procedura, controllo richieste e tempi.
- [ ] Pubblicare informativa definitiva e aggiornare scelta di registrazione, QR e prenotazione con versioni esatte; nessuna checkbox preselezionata, scelta distinta per ogni condivisione, nessun consenso retroattivo.
- [ ] Eseguire test con account autorizzati, Safari iPhone, accesso inter-locale, revoca, nessuna divulgazione dei dati preesistenti, contestazioni; verificare antiabuso e approvazione.
- [ ] Solo dopo tutti i controlli e decisione documentata, allineare gate server e browser reputazione QR e prenotazioni, verificare data/versione e monitoraggio. Nessun cambio Stripe.
- [ ] Form contatti commerciali: recapito e informativa specifica, anti-bot e endpoint pronti; non aprire prima.
 
## Testo breve proposto per UI (non approvato)
Registrazione: “Ho letto l'informativa privacy” separato da “Accetto le condizioni del servizio”. Nessuna autorizzazione generale alla condivisione. Eventuale marketing separato e facoltativo.
QR: “Condividi solo se lo desideri. Il locale potrà consultare voto, data e nome dei locali delle visite già autorizzate. Anche la valutazione di questa visita potrà essere condivisa in futuro. Puoi revocare la scelta dal Profilo. Il QR normale funziona ugualmente.”
Prenotazione: “Autorizzo solo il locale di questa prenotazione a consultare le mie valutazioni già condivisibili. Non è necessario per prenotare. Posso revocare l'autorizzazione.”
Non pubblicare questi testi come versione definitiva prima della verifica dell'informativa, della libertà della scelta e del processo tecnico.

## Anteprima funzionale
QR normale e QR condiviso sono provabili nell’anteprima isolata con token DEMO-ONLY non validi per check-in reali. L’anteprima cliente contiene una prenotazione fittizia e permette di simulare autorizzazione e revoca. Nessuna chiamata di scrittura al database; gate di produzione invariati. Non costituisce approvazione DPIA.

## Decisioni operative confermate dal titolare — 28/11/2026
- Esito 18+ verificato da operatore con metodo proporzionato, senza documenti archiviati.
- Recensioni conservate 12 mesi salvo necessità documentate; nessuna cancellazione reale fino al collaudo di dipendenze, premi, eccezioni e backup.
- DinerPass acquisiti conservati: tabella unlocks separata, non dipende dalle recensioni per le edizioni già sbloccate.
- Consenso distinto per ricevere nuove recensioni e condividerle; revocabile, prenotazioni e presenze ordinarie indipendenti.
- Moderazione assistita dall'AI, decisioni umane e sospensione per violazioni.
Migrazione gooddiner_review_eligibility.sql: registra consensi separati, esito 18+ e audit; impedisce nuove recensioni prive dei requisiti prima della visita e impedisce nuovi grant di condivisione non idonei. Richiede verifica di installazione e aggiornamento dei vecchi test SQL sintetici che non creavano consensi. La verifica umana di età deve essere organizzata e collaudata; non dichiararla completata. Nessuna apertura della condivisione, nessuna modifica Stripe. 

## Revisione del titolare: durata e reciprocità
La cancellazione generalizzata a 12 mesi non è più la regola di prodotto confermata. Sospendere l'implementazione di job distruttivi e riesaminare necessità e durata legittima nella DPIA. La finestra di consultazione di 12 mesi resta invariata. Nuovo requisito: recensione cliente verso ristorante dopo presenza confermata. Specifica e decisioni aperte: docs/reciprocal-reviews.md. Nessun gate modificato.

## Reciprocità e ritardo confermati
Il titolare approva pubblicazione dopo 24 ore e scheda del locale. Interpretazione: dall'invio, senza anticipazione. Anteprima isolata implementata. Backend deve differire anche conteggi e premi, preservare storico preesistente, verificare moderazione e informativa; gate reali invariati.

La durata delle recensioni personali torna a 12 mesi, salvo eccezioni documentate; le recensioni dei locali non hanno scadenza automatica, salvo rimozioni legittime. La condivisione tra locali verificati resta elemento centrale, autorizzata. Nessun job di cancellazione ancora installato.

## Ciclo tecnico recensioni
Backend reciproco, 24 ore, scadenza annuale e console moderazione implementati. Collaudare flusso UI su account autorizzati. Nessuna approvazione DPIA implicita; condivisione inter-locale rimane chiusa. Non trattare esito age_check come autodichiarazione.

## Cinque decisioni confermate il 28/11/2026
Consenso distinto, accordi con i locali, supervisione umana assistita, tempi di conservazione proposti, pilota limitato confermati. Consultare docs/controlled-reputation-pilot.md per implementazione e condizioni residue. Non serve riconfermare le decisioni.

## Sei approvazioni definitive
Registrate tutte le sei approvazioni condizionate. Evidenze fornitori e condizioni di rilascio: docs/reputation-release-evidence-final.md. Nessuna ulteriore approvazione di prodotto richiesta.
