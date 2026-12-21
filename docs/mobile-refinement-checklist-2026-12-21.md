# GoodDiner — rifiniture da screenshot iPhone, 21 dicembre 2026
Baseline pubblicata 7b53edce; interventi UI soltanto, nessuna migrazione o feature flag.
- [x] Header in flusso sticky, altezza compatta, safe area, reset scroll al cambio effettivo di schermata; mantenere scroll sui refresh della stessa schermata.
- [x] Barra inferiore integrata, opaca, quattro destinazioni originali, target 46px, spazio a fine pagina.
- [x] Home: saluto, hero e azioni rapide compatti, titolo unico DinerPass, artwork e QR invariati.
- [x] Attività: intestazione e quattro sezioni più compatte; filtri a scomparsa, contatore attivi e risultati immediati; larghezza date Safari controllata; ricerca/azzeramento invariati.
- [x] Agenda: titolo e aggiorna in una riga, stato operativo compatto, navigazione primaria segmentata; archivio dentro blocco servizio; riepilogo compatto, conservati sala, attesa, impostazioni, azioni, registro.
- [x] Cache PWA nuova versione.
- [ ] Collaudo dei passaggi, focus, overflow del campo data, scorrimento e visibilità dei risultati su WebKit/Chromium. Non dichiarare superato prima dei log.
- [ ] Verifica esatta del build Vercel; rilascio solo dopo esiti verdi. 
Non modificare la funzione Turnstile, Studio, permessi, dati, premi o integrazioni. 

The targeted browser suite checks the real render path (not just preview navigation), same-screen scroll retention, date bounds when expanded, filter state and reset, footer clearance, 44px targets, and merchant agenda hierarchy. External requests are blocked.
