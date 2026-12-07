# GoodDiner – email di servizio per le prenotazioni

## Stato
Candidato non attivo. Non modifica l'SMTP Auth di Supabase, né le notifiche push esistenti.
Non contiene credenziali, indirizzi di clienti o invii reali. Nessun servizio di marketing esterno.

## Flusso
- Solo prenotazioni online. Richiesta in attesa, conferma, modifica, annullamento, rifiuto e scadenza per il cliente. Per il ristoratore, nuova richiesta/prenotazione, modifica, annullamento e alcuni cambi di stato pertinenti; non viene inviato un promemoria al ristoratore.
- Promemoria cliente circa due ore prima dell'arrivo (se la prenotazione è confermata, nuova dopo l'attivazione, e mancano almeno 15 minuti). La coda è indipendente dai push e non backfilla le vecchie prenotazioni.
- Gli eventi in coda ormai superati vengono invalidati. Il destinatario e la sua email confermata vengono verificati al claim. Una lease esclusiva per invio e limite iniziale di 30 tentativi al giorno (fuso Europe/Rome); esiti incerti non ripetuti automaticamente. Un messaggio già in volo non può essere richiamato.
- Stato accepted = SMTP ha accettato il messaggio, non prova di consegna nella casella. failed = errore noto; uncertain = esito non verificabile. Conservazione esiti 30 giorni. Nessun nome, indirizzo email o testo del messaggio persistito nell'outbox; solo riferimenti e dati minimi.
- Il layout contiene il logo PNG esistente, URL ufficiale e supporto. Testo semplice incluso per compatibilità.

## Gate prima dell'attivazione (tutti obbligatori)
1. Eseguire il file SQL `database/gooddiner_booking_email_outbox.sql` in un ambiente isolato e testare trigger, concorrenza, lease, RLS/grant, scadenze, deduplicazione e budget. Non attivare il trigger in produzione fino all'esito positivo. La migrazione è intenzionalmente disabilitata per impostazione iniziale. Verificare anche la politica di retention e le cancellazioni dati.
2. Integrare l'adapter Node nella directory Vercel /api, installare una versione Nodemailer verificata e bloccata (package-lock), verificare npm audit e CI. L'adapter oggi è solo sorgente, non una route attiva.
3. In Vercel (solo progetto buontavolo / Production), configurare direttamente come segreti server-side: GD_BOOKING_MAIL_SMTP_USER (indirizzo iCloud principale), GD_BOOKING_MAIL_SMTP_PASSWORD (nuova password specifica Apple dedicata), GD_BOOKING_MAIL_DB_KEY (chiave service_role JWT del progetto GoodDiner, mai esporla al client), GD_BOOKING_MAIL_CRON_SECRET (random >=32 caratteri). Lasciare GD_BOOKING_MAIL_ENABLED=false fino al test. Non leggere, copiare o modificare la password SMTP di Supabase Auth.
4. Configurare una schedulazione protetta via Supabase pg_cron + pg_net, usando il Vault per il segreto del worker. Nessuna chiamata pubblica senza autenticazione. Verificare frequenza e quote; un'esecuzione elabora al massimo un invio e ritorna solo lo stato aggregato. Non schedulare su Vercel Hobby senza verificarne le limitazioni.
5. Con una casella di prova autorizzata, testare STARTTLS su smtp.mail.me.com:587, visualizzazione iOS/Android, ricezione in Gmail, mittente, SPF/DKIM/DMARC, tempi, annullamento, mancato invio in caso di dati non validi, eventuale throttling. Verificare che il budget lasci margine alle email di autenticazione; il limite locale non conta gli invii Auth o personali iCloud.
6. Dopo prova e revisione, attivare la coda con enabled_at=now() e enabled=true e l'adapter. Monitorare accepted/failed/uncertain, non reinviare manualmente senza verificare prima l'esito.
7. Collegare la schermata Comunicazioni di Studio tramite endpoint autorizzato lato server, mostrando solo aggregati e nessun dato sensibile. Non esporre service_role. Le newsletter restano separate e disabilitate; iCloud è progettato per uso personale.

## Arresto sicuro
Disabilitare subito il worker e la coda in caso di errore; fermare il cron. Nessuna modifica alle email Auth. Conservare il registro per la diagnosi e non riaccodare automaticamente gli esiti incerti.

## Collaudo svolto
16 controlli template (13 varianti, 3 input non validi), 7 controlli worker con trasporto e RPC simulati. 0 invii reali. Schema sorgente ispezionato nel database dedicato; migrazione non eseguita, SMTP non collaudato, Studio non integrato.

## Aggiornamento QA dopo il rapporto di Massimo
L'adapter è ora esclusivamente QA: VERCEL_ENV=preview, GD_BOOKING_MAIL_QA_ENABLED=true, GD_BOOKING_MAIL_ENABLED diverso da true, URL Supabase HTTPS esatto di un progetto isolato, GD_BOOKING_MAIL_QA_PROJECT_REF corrispondente e diverso da quello di produzione, GD_BOOKING_MAIL_QA_DB_KEY dedicata, GD_BOOKING_MAIL_QA_RECIPIENTS con 1–5 caselle autorizzate. Nessun fallback alla produzione. Non usare dati copiati da clienti reali. Il destinatario è verificato prima di chiamare SMTP; oggetto [TEST]. Non impostare ancora credenziali; manca il progetto isolato verificato, l'esposizione protetta della route e la dipendenza bloccata. La procedura di produzione descritta sopra è sospesa e richiederà revisione separata dell'adapter. Il link ristoratore ora punta a /?gd_booking_agenda=1: accesso richiesto e apertura dell'agenda del locale attivo soltanto per il gestore verificato. Non è ancora un collegamento a uno specifico ristorante o prenotazione; verificare il caso multi-locale e il login in anteprima. Le modifiche sono in PR draft, non pubblicate.
