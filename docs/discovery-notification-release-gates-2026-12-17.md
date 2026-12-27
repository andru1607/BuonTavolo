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

## Riesame integrato pre-lancio — 18 dicembre 2026, ciclo 35

Decisione tecnica: NO-GO per il rilascio integrale finché restano gate non verificati. Non confondere candidato verde con prodotto collaudato. La produzione verificata via Vercel è e1a20fdf, READY. Il candidato iniziale 07a7d7a1 discende da e1a20fdf (203 commit avanti, zero indietro) e dalla PR #121 allineata f9c62a10 (174 avanti, zero indietro); nessuna fusione indiscriminata con #119. Restano da verificare le variazioni successive e lo schema integrale. L'ultima preview individuata nella ricerca per ramo è READY su e78dd2c9, non sul candidato finale.

| Area | Evidenza corrente e condizione di rilascio |
| --- | --- |
| Database / sicurezza | Metadati live read-only: 0 tabelle public leggibili da anon/authenticated senza RLS, 0 funzioni public SECURITY DEFINER eseguibili da anon. Non prova isolamento di ogni riga/RPC. Advisor: 1 INFO (RLS senza policy), 3 WARN (extension in public, funzione definer eseguibile da authenticated, password compromesse); performance 3 avvisi (FK, initplan RLS, indice inutilizzato). Riesaminare oggetti e dipendenze in QA prima di cambiare ACL/estensioni/indici; protezione password compromesse richiede Pro o superiore secondo documentazione Supabase, non attivare costi senza consenso. |
| MFA e deleghe | 1 operatore, 0 TOTP verificati. Nessuna branch dev nel progetto; nessuna tabella con nomi staff/delegat/member/manager negli schemi public/gd_private (non prova assenza di altri modelli). Verificare enrollment/recupero reale e contratto deleghe/revoca; nessuna concessione di permessi. |
| Recensioni, premi e privacy | Live: personal_reviews_enabled=true, rewards_enabled=true; candidato frontend rewardsEnabled=false, structuredReviewsEnabled=false, factualNoShowEnabled=false, mfaSetupEnabled=false, condivisione off. 0 pendenti sui due lati, 0 visite unilaterali recenti, 0 richieste privacy aperte al controllo. Ripetere preflight prima del cutover, non cambiare flag o migrare finché decisioni legali e progresso storico non approvati. Nessuna garanzia di conformità. |
| Prenotazioni, sala, geolocalizzazione | Frontend: ricevute posizione e controlli agenda validate, scope e licenza verificati; contratti SQL effettivi letti in sola lettura. Prove negative e concorrenza su schema isolato ancora mancanti. |
| UX e PWA | Test simulati e touch target 44px; dispositivo iOS/Android, percorsi cliente/ristoratore e rollback PWA coordinato ancora da collaudare. |
| Push/email | Nessuna tabella con nome booking/email negli schemi controllati; outbox PR #69 separata, non integrata. Non inviare test a clienti reali. Confermare consegna e link su account di test. |
| Infrastruttura | Vercel canonical, preview protetta; verificare build esatta dopo CI e limiti piano. Non disabilitare protezione, non promuovere preview o ripristino incompatibile. |
| Legale | Titolare, consulente e decisioni nel dossier legale: trattamento reputazionale, DPIA, retention, no-show, premi pregressi, mappa e modello commerciale. Mancata approvazione rimane blocco. |

Riferimenti advisor: https://supabase.com/docs/guides/database/database-advisors e https://supabase.com/docs/guides/auth/password-security . Nessuna scrittura live, nuova branch a pagamento, invio, promozione o cancellazione in questo riesame.

## Collaudo fisico mirato e accettazione punti 3/5/7
Usare preview verificata su schema QA, tre sedi A/B/C sintetiche, due account cliente, proprietario A/B e altro proprietario C; niente dati reali, nessuna email o push a destinatari non autorizzati. Per ogni prova annotare commit, ambiente, modello/OS/browser, ora, risultato PASS/FAIL/BLOCCATO e prova redatta senza token, QR attivi, dati personali o segreti.

| Caso | Accettazione |
| --- | --- |
| Prenotazioni 1/8/9, modifica, annullamento, ultimo coperto | Stato cliente e agenda sede coerenti dopo ricarica; seconda richiesta concorrente non supera disponibilità |
| QR iOS Safari/PWA e Android Chrome/PWA | Permesso concesso/negato, lettura valida e scaduta, stesso codice ripetuto, cambio sede, schermo bloccato, ritorno in primo piano e codice manuale; fotocamera spenta quando non usata; una sola presenza confermata |
| Notifiche | Permessi e installazione iOS, attivazione, test in coda, consegna visibile, apertura campanella; off dispositivo e off tutti verificati anche server-side; logout/cambio account senza notifiche del precedente account |
| MFA | Operatore sintetico: enrollment, errore codice, verifica concorrente, risposta persa, AAL1/AAL2, riapertura, logout e recupero autorizzato; non condividere segreto o OTP, non forzare enforcement prima del recupero |
| Privacy | Informative coerenti con feature flag; accesso/rettifica/revoca/contestazione; chiusura ticket distinta da cancellazione; nessuna condivisione reputazione tra sedi e nessun dato sulla lockscreen |

Stato: prove automatiche e revisione software, non collaudo fisico né approvazione legale. Le prove reali restano da eseguire su dispositivi/account autorizzati e ambiente isolato. Non far partire scritture live, MFA enforcement, SMTP o nuovi costi per completare il protocollo.
