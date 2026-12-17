# GoodDiner — verifica integrata mappa e comunicazioni (17 dicembre 2026)

**Candidato non applicato.** Nessun deploy, invio o cambiamento del database live. Non integrare la preview email nella produzione.

## Mappa generale
- Directory live: 3 locali verificati con vetrina pubblicata; 3 con coordinate valide; 0 con foto editoriali. Conteggi aggregati in sola lettura, nessun dato identificativo esportato.
- Il RPC marketing_directory non restituisce coordinate. Il candidato database/candidates/gooddiner_discovery_map_2026_12_17.sql estende il contratto con published e coppia latitudine/longitudine, senza indirizzi, dati cliente, premi, nuove tabelle o grant. Mantiene filtro pubblicazione/verifica/sospensione, login e limite esistente 100. Le coordinate nulle, non finite, fuori limite o 0/0 rimangono assenti. Prima di applicare verificare che l'informativa di pubblicazione copra la posizione pubblica anche quando il locale non è prenotabile; in caso contrario introdurre consenso esplicito, non pubblicare.
- Prove in ambiente isolato: utente non autenticato respinto; cliente A/B vede solo vetrine pubblicate, verificate, non sospese; nessuna posizione per vetrina nascosta, coordinate invalide o assenti; nessun indirizzo aggiunto; ricerca per comune e nome, ordinamento, limite 100 e payload precedenti invariati; confronto ACL e owner prima/dopo. Test modifica/sospensione/ritiro pubblicazione e vecchio client PWA. Verifica browser Leaflet e fallback. Rollback: ripristinare definizione precedente e ACL verificati durante preflight, senza alterare dati. Il candidato deve essere collaudato prima del cutover.

## Push ed email
- Metadati aggregati live: heartbeat worker negli ultimi 10 minuti; 1 dispositivo registrato; 0 ricevute di consegna push nelle ultime 24 ore. Non dimostra un guasto né la consegna al dispositivo. Nessun test inviato.
- Il contratto push distingue servizio pronto, sottoscrizione, test in coda, accettazione dal provider. La UI non deve chiamare consegnato un messaggio semplicemente accodato/accettato.
- Nessuna tabella booking email trovata. Il codice e la migration outbox sono nella PR #69, ancora aperta e separata. Il suo build è progettato per QA, non produzione; il worker invia al massimo un claim per esecuzione e non ritenta un esito ambiguo. Non fondere la PR direttamente. Serve database QA isolato, allineamento con release corrente, verifica link e destinatari, allowlist e prova SMTP autorizzata. Non cambiare SMTP Auth. Non copiare segreti, non usare clienti reali.

## Gate
Nessuna promozione finché non sono completati collaudo SQL isolato e ACL, concorrenza prenotazioni, test reali push/email su dispositivi autorizzati, gate compliance esistenti e CI sul commit finale.
