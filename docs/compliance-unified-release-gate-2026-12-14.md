# Ciclo unificato GoodDiner — stato e collaudo
14 dicembre 2026. Candidato non pubblicabile senza completare i gate. Base: branch PR #117; incorpora query di audit #118. Non unire le PR sovrapposte separatamente senza riconciliare i commit.

## Eseguito
- Inventario statico 44 RPC privilegiate, tutte senza EXECUTE anon e con search_path vuoto; elenco e test dinamici necessari in docs/security.
- 13 controlli strutturali del candidato eseguiti su sorgenti riletti da GitHub, tutti passati; 8 controlli SQL read-only precedenti passati su produzione (#118).
- Lettura aggregata: 0 voucher, 0 prenotazioni attive con voucher; 1 visita confermata, 1 recensione positiva, 0 account con carry positivo. Nessun dato identificativo letto.
- Correzione frontend dell'export personale: listener auth annulla anche A→B→A, rimozione listener in finally, email dall'utente verificato, regressione aggiunta a suite esistente.
- SQL candidato con controllo drift su 4 definizioni, abort se esistono voucher/booking collegati, spegne rewards e non personal_reviews. Conserva righe e unlock esistenti; progressione DinerPass da locali distinti con visita confermata negli ultimi 12 mesi, senza recensione. Nessuna riattivazione buoni.
- Limite 30 giorni lato server candidato per recensioni del servizio; non modifica il periodo di feedback personale del ristoratore. UI allineata al termine in elenco visite, apertura del modulo e invio (commit 193a35e); anteprima demo mantenuta separata.
- Bozze privacy, termini, regolamento, DPIA, retention e incident response, non pubblicabili senza dati titolare e revisione.
## Gate bloccanti
- CI completa sul commit, test su DB isolato (non eseguire il candidato su produzione), test browser/mobile. Nessun risultato dichiarato per test non eseguiti.
- Verificare tutte le RPC di lettura recensioni e cache, verificare la UI a 30 giorni in browser e la pubblicazione su DB isolato. Definire e implementare gate bilaterale anti-ritorsione su entrambi i flussi (non ancora implementato); integrare e verificare PR con 3 criteri, contestazioni, motivazioni strutturate, no-show separato. Non riattivare condivisione.
- Verificare tutte le vie premio (compresi trigger, booking, marketing, demo e testi pubblici); schema drift e diritti maturati al momento del cutover. Documentare passaggio dei progressi già maturati prima di disattivare. Separare le condizioni legali dei premi; verificare rollout e rollback. La query candidata NON abilita buoni basati su visite.
- Test multiutente per 44 RPC e helper; verificare privilegi in altri schemi, storage, sessioni, MFA, protezione password compromesse, export/cancellazione e incidenti. Non revocare privilegi indiscriminatamente.
- Firma/approvazione titolare, basi giuridiche, DPIA, DPA/trasferimenti, legale e commercialista; aggiornare policy pubbliche solo con informazioni vere.
- Produzione invariata. Nessuna migrazione o deploy autorizzato da questo pacchetto.

## Aggiornamento successivo
- Eseguiti 7 scenari sulla funzione JS effettiva di eleggibilità temporale e 4 verifiche strutturali del suo collegamento all'interfaccia: tutti PASS (test aggiunti alla suite candidata).
- Eseguiti 3 controlli con mock auth sulla funzione di esportazione effettiva: export ordinario, cambio A→B→A respinto, listener rimosso; tutti PASS. Non equivalgono a test Supabase, CI o browser.
- Restano da verificare la CI, la semantica temporale DB e il comportamento multiutente in ambiente isolato. Nessuna produzione modificata.

## Ciclo integrato successivo: recensioni, contestazioni, DinerPass e operatori
- Controller e SQL candidato includono tre criteri 1–10, motivazioni predefinite, media arrotondata, controllo sede/visita/scadenza, colonne nullable per lasciare intatti gli storici. Esportazione include i criteri quando il flag è attivo. Il flag frontend rimane false: attivarlo soltanto con migrazione coordinata, revoca RPC legacy, invalidazione cache e verifica rollback. La recensione personale attuale resta attiva.
- Proposta anti-ritorsione: per le nuove recensioni, finestra invio 30 giorni e pubblicazione non prima del giorno 31 dalla visita per entrambe le parti; la revisione anticipata quando entrambe inviano non è implementata. Da verificare con legale anche compatibilità temporale con normativa recensioni dei locali. Il worker esistente è modificato nel candidato, non è stato eseguito. Verificare tutte le RPC, cache, esportazioni, statistiche, notifiche e flussi pubblici su clone prima di rilascio.
- Invio contestazioni e recensioni: blocco risposte obsolete se cambia account/sede; la RLS live richiede titolarità e recensione pubblicata, vincolo UNIQUE impedisce duplicati. No test di scrittura su utenti reali. Moderazione umana e possibilità di contestare restano; il collaudo operatori end-to-end è aperto.
- DinerPass: query per locali verificati distinti, visita confermata, finestra 12 mesi, esclusione auto-scansione, sospensione e visite future. Nessun nuovo carry basato su voto; unlock esistenti conservati. Query esatta adattata a CTE con 11 visite fittizie su PostgreSQL: 2 locali idonei come atteso. Buoni non riattivati. Workflow QA modello aggiunto, non equivale a test migrazione completa.
- MFA: candidato separato per 12 RPC con accesso operatori, verifica AAL2 oltre a ruoli esistenti; rami cliente support/no-show preservati. Non attivare senza enrollment, recovery, verifica Studio e altri endpoint. Password compromesse e altri privilegi restano da verificare. Fonte tecnica https://supabase.com/docs/guides/database/postgres/row-level-security .
- Test: 1.073 asserzioni mirate PASS su sorgenti riletti da GitHub con harness JS (1.000 combinazioni valide, 7 invalidi, 8 scenari di invio/contestazione mock, controlli strutturali e temporali); 3 risultati PostgreSQL su CTE sintetici PASS (2 locali, 1.000 medie, scadenza comune); 8/8 controlli SQL metadata live PASS. CI integrale, workflow modello e migrazione reale non verificati. Non confondere numero asserzioni con numero flussi end-to-end.
- Nessun deploy né modifica DB. Confermare titolare, basi, termini, retention, DPIA, modello premi e protezione anti-ritorsioni con professionista; non dichiarare conformità. Il dossier rimane bozza.
