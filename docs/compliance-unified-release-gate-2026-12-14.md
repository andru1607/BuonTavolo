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
