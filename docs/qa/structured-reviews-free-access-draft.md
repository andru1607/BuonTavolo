# Tre criteri recensioni e gratuità: preparazione collaudo isolato

Stato: BOZZA NON APPLICABILE IN PRODUZIONE. Non eseguire il SQL senza validazione in un database di prova separato. Base 1d990814. Nessun aggiornamento dello schema o dati reali eseguito.

## Recensioni: contratto verificato 9 dicembre
La funzione effettiva public.publish_guest_review(uuid, integer, text) accetta un solo punteggio. public.reviews non contiene i tre criteri. Recuperata la proposta del 1 dicembre dal registro GitHub issue 33 comment 7318909866; non è una migrazione collaudata.
- Cortesia, puntualità e comportamento: tre interi obbligatori 1–10. Proposta tecnica: media aritmetica arrotondata all'intero più vicino, coerente con la scala attuale. Per esempio 8, 9, 7 = 8. Il server determina il voto. I premi continuano a usare il voto complessivo secondo le regole esistenti, da verificare.
- Storico: nessuna retrocompilazione; valori dei criteri null per recensioni precedenti e per eventuali flussi automatici no-show. Non alterare commenti, esiti o date. Non cambiare consensi, feature flag, autorizzazioni, moderazione o ritardo di pubblicazione.
- Il wrapper candidato riusa la RPC esistente e i suoi controlli su presenza, locale, licenza, lock e duplicati. Prima di attivarlo verificare esplicitamente le autorizzazioni di ricezione e la separazione da condivisione. Verificare anche la funzione di moderazione, accessi alle colonne, export, retention, contestazioni e score automatici.
- La compatibilità temporanea con la RPC a voto singolo non rende obbligatori i tre criteri. Prima del rilascio definitivo progettare la revoca dell'accesso diretto alla vecchia RPC per i client, senza interrompere i flussi automatici o la PWA. La UI aggiornata deve conservare i controlli di sessione della PR 83 e non interrogare colonne non presenti.

### Proposta SQL preesistente (solo testo, non migration)
```sql
BEGIN;
ALTER TABLE public.reviews ADD COLUMN courtesy_score integer, ADD COLUMN punctuality_score integer, ADD COLUMN behavior_score integer;
ALTER TABLE public.reviews ADD CONSTRAINT reviews_criteria_consistent CHECK (
 (courtesy_score IS NULL AND punctuality_score IS NULL AND behavior_score IS NULL)
 OR (courtesy_score IS NOT NULL AND punctuality_score IS NOT NULL AND behavior_score IS NOT NULL
 AND courtesy_score BETWEEN 1 AND 10 AND punctuality_score BETWEEN 1 AND 10 AND behavior_score BETWEEN 1 AND 10
 AND rating = (courtesy_score + punctuality_score + behavior_score + 1)/3));
CREATE FUNCTION public.publish_guest_review_criteria(p_visit_id uuid,p_courtesy integer,p_punctuality integer,p_behavior integer,p_comment text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE new_review uuid;
BEGIN
 IF auth.uid() IS NULL OR p_courtesy IS NULL OR p_punctuality IS NULL OR p_behavior IS NULL
 OR p_courtesy NOT BETWEEN 1 AND 10 OR p_punctuality NOT BETWEEN 1 AND 10 OR p_behavior NOT BETWEEN 1 AND 10 THEN
  RAISE EXCEPTION 'RECENSIONE_NON_VALIDA';
 END IF;
 new_review := public.publish_guest_review(p_visit_id,(p_courtesy+p_punctuality+p_behavior+1)/3,p_comment);
 UPDATE public.reviews SET courtesy_score=p_courtesy,punctuality_score=p_punctuality,behavior_score=p_behavior WHERE id=new_review AND rater_id=auth.uid();
 IF NOT FOUND THEN RAISE EXCEPTION 'RECENSIONE_NON_VALIDA'; END IF;
 RETURN new_review;
END;
$function$;
REVOKE ALL ON FUNCTION public.publish_guest_review_criteria(uuid,integer,integer,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_guest_review_criteria(uuid,integer,integer,integer,text) TO authenticated;
COMMIT;
```

### Criteri di accettazione
Database isolato, dati fittizi: 1000 combinazioni valide; null, zero, 11, frazionari, campi mancanti; cliente/anonimo/ristoratore non autorizzato; locale non verificato/sospeso; presenza non confermata o altrui; consensi/flag negati; doppio invio concorrente, contestazione, pubblicazione differita, storico intatto, export e rollback. Verificare la regola di premi e no-show. Non dedurre punteggi non raccolti.

## Gratuità ristoratori: audit 9 dicembre
merchant_licenses.active_until è NOT NULL. Due gate centrali usano status trialing/active, scadenza futura, proprietario verificato e locale non sospeso. Non è sufficiente cambiare get_my_merchant_license o nascondere la data nella UI.
13 funzioni da classificare e testare:
- gd_private.assert_merchant_access, public.get_my_merchant_license (gate accesso).
- gd_private.booking_action, booking_schedule, manager_insights (catalogo, slot, prenotazioni e attese).
- gd_private.reward_action, reward_map (offerte e premi).
- public.gooddiner_venue_page, marketing_directory (disponibilità pubblica).
- gd_private.create_merchant_trial, set_merchant_license (creazione e amministrazione).
- public.marketing_partner, marketing_rewards_operator (metriche e incentivi, non trasformare automaticamente vecchie licenze in diritto a premi).
Proposta da collaudare: togliere la scadenza commerciale come requisito di accesso per licenze trialing/active già assegnate, preservare verifica, sospensione esplicita, controllo del proprietario, regole prenotazioni, limiti e policy. Non concedere accesso automaticamente a licenze mancanti o stati non previsti. Per i futuri locali definire la creazione della licenza gratuita senza timer commerciale e rendere coerente la rappresentazione amministrativa; non utilizzare date arbitrarie o infinity come scorciatoia. Non modificare la policy dei prodotti futuri, pagamenti, commissioni o premi senza verifica.
Collaudo: matrice licenza attiva/scaduta/mancante/sospesa × locale verificato/non verificato/sospeso × proprietario/terzi; poi catalogo, slot, prenotazioni cliente, QR, recensioni, attese e premi. Verifica risposte coerenti e rollback delle definizioni SQL. Nessun deploy o modifica DB ora.

## Push: evidenza aggregata
Audit in sola lettura: worker pronto, 1 dispositivo registrato con test accettato, nessun test pendente e nessun dispositivo con failure. Accettazione provider non equivale a ricezione sullo schermo del telefono. Nessun endpoint, chiave o account letto o mostrato. Verificare in seguito dispositivi autorizzati senza invii a clienti reali.
