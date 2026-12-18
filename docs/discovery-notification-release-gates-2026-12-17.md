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

## Gate account e deleghe (18 dicembre 2026)

Nessuna delega viene abilitata dal frontend finché il contratto di autorizzazione server non è verificato. La selezione corrente è limitata alle sedi di proprietà verificate e non sospese. La ricerca nel repository predefinito non ha restituito risultati per restaurant_staff, restaurant_members, delegate o responsabile sala; non costituisce prova di assenza nel database live.

| Scenario | Risultato richiesto prima del rilascio |
| --- | --- |
| Proprietario A/B | Nessuna lettura o scrittura su sede altrui, anche alterando payload e ID |
| Responsabile sala | Accesso esplicito solo alla sede assegnata e alle operazioni agenda/sala/presenze autorizzate; niente ruoli proprietario, fatturazione, esportazioni o gestione deleghe |
| Revoca / sospensione | Accesso negato dal server anche con sessione precedente; dati della sede non più visibili |
| Cambio account / logout | Dati e QR precedenti rimossi subito; risposte tardive non ripristinano l'identità precedente |
| Recupero password e MFA | Link reale di recupero su account sintetico, scaduto/riutilizzato/identità diversa respinti; MFA e recupero verificati su dispositivo reale |

Stato: verifiche frontend simulate, prove server e dispositivi reali BLOCCATE/non eseguite. Non attivare deleghe, modificare grant o migrare dati live sulla base della sola UI. Verificare anche la PR compliance #119 prima di integrare il pacchetto.

## Riconciliazione preliminare PR #119 / #123 — 18 dicembre 2026

Confronto rispetto a main 96c076202eb798f51e950ada78a95873c0332b11: candidato #123 (4adffbe0) 102 file modificati, #119 (b334b3a6) 35; tutti i 35 percorsi della #119 compaiono anche nella #123. I due head hanno Quality, audit mobile e QA compliance verdi. Verifica contenuto: config, candidato factual no-show e studio/studio.js identici. Nei candidati operator MFA e studio MFA della #123 sono presenti guardie aggiuntive di enrollment TOTP, nel candidato review/reward guardie per transizione legacy e richieste privacy aperte; nessuna riga esclusiva della #119 rilevata in questi tre file con confronto per appartenenza. client-export.js differisce per ordinamento secondario ID nella #123. Il confronto non dimostra equivalenza semantica o assenza di conflitti negli altri file. Non sovrascrivere questi miglioramenti con una fusione cieca; confronto a tre vie, verifica SQL/ACL e collaudo del commit consolidato restano gate. Nessun merge/deploy in questo ciclo.
