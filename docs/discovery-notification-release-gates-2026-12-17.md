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

## Collaudo operativo per sede pilota (18 dicembre 2026)

Stato iniziale: NON ESEGUITO per tutte e tre le sedi. Nessun account o destinatario reale utilizzato. Ripetere separatamente per ogni sede autorizzata, evitando orari di chiusura e usando account di test su ambiente isolato. Registrare identificativo interno della sede, commit, ambiente, data, dispositivo, risultato PASS/FAIL/BLOCCATO e riferimento alla prova priva di dati personali. Non aggregare sedi con esiti diversi.

| Prova | Risultato atteso | Evidenza minima |
| --- | --- | --- |
| Vetrina e ricezione | Visibilità e prenotazioni indipendenti; chiusure, capacità e fasce reali coerenti | Stato e schermata della sede |
| Prenotazioni 1/8/9 ospiti | Fino a 8 conferma se disponibile, da 9 richiesta; modifica/annullamento e concorrenza senza sovraprenotazioni | Stati cliente/agenda e conteggio coperti |
| QR e presenza manuale | Codice valido una sola volta; scadenza, duplicati e rete interrotta non duplicano la visita; alternativa manuale | Registro prima/dopo su dati sintetici |
| Marketing Kit | Link/QR cartacei della sede corretta; richiesta entro 30 minuti, scaduta non azionabile; materiale leggibile | Scansione fisica e attribuzione |
| Push ed email | Recapito effettivo su dispositivi autorizzati, destinatari e link corretti; accodato distinto da consegnato | Ricevuta provider e dispositivo, senza token |
| Isolamento e assistenza | Cambio sede/account non mostra dati altrui; richiesta privacy/assistenza tracciata | Prove negative con due identità di test |

Non promuovere in produzione se fallisce una prova di sicurezza, privacy, concorrenza o recapito necessario; applicare anche i gate di compliance e mappa già elencati.
