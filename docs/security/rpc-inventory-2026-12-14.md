# Inventario RPC con privilegi elevati — 14/12/2026
Fonte: metadati e corpi delle funzioni in produzione, lettura senza dati utente. 44 firme. Verifica statica dei segnali di autorizzazione, non certificazione: la presenza di auth.uid() non dimostra l'effettivo isolamento in tutti i rami. Nessun test impersonando utenti reali.
| Funzione | Anon execute | search_path vuoto | auth.uid nel corpo | Controllo dinamico da fare |
|---|---|---|---|---|
| `checkin_guest(p_qr_token text, p_restaurant_id uuid)` | NO | SI | SI | Titolarità e autorizzazione sede |
| `get_my_merchant_license(p_restaurant_id uuid)` | NO | SI | SI | Titolarità e autorizzazione sede |
| `gooddiner_activity_notifications(p_action text, p_keys jsonb)` | NO | SI | SI | Identità e perimetro dati |
| `gooddiner_ai_moderation_quota()` | NO | SI | SI | Ruolo operatore e MFA |
| `gooddiner_email_campaigns(p_action text, p_payload jsonb)` | NO | SI | SI | Ruolo operatore e MFA |
| `gooddiner_email_preferences(p_allow boolean)` | NO | SI | SI | Identità e perimetro dati |
| `gooddiner_export_private(p_category text, p_offset integer)` | NO | SI | SI | Diritti, accesso e contestazione |
| `gooddiner_merchant_rules(p_restaurant uuid, p_accept boolean)` | NO | SI | SI | Titolarità e autorizzazione sede |
| `gooddiner_no_show_feedback(p_action text, p_payload jsonb)` | NO | SI | SI | Diritti, accesso e contestazione |
| `gooddiner_operator_restaurants(p_action text, p_payload jsonb)` | NO | SI | SI | Ruolo operatore e MFA |
| `gooddiner_privacy_operator_queue()` | NO | SI | SI | Ruolo operatore e MFA |
| `gooddiner_push_device(p_action text, p_subscription jsonb)` | NO | SI | SI | Identità e perimetro dati |
| `gooddiner_reputation_pilot(p_action text, p_payload jsonb)` | NO | SI | SI | Ruolo operatore e MFA |
| `gooddiner_retention_hold(p_kind text, p_key text, p_reason text, p_until timestamp with time zone)` | NO | SI | SI | Ruolo operatore e MFA |
| `gooddiner_review_moderation(p_action text, p_payload jsonb)` | NO | SI | SI | Ruolo operatore e MFA |
| `gooddiner_stop_reputation(p_reason text)` | NO | SI | SI | Ruolo operatore e MFA |
| `gooddiner_support(p_action text, p_payload jsonb)` | NO | SI | SI | Diritti, accesso e contestazione |
| `gooddiner_venue_page(p_restaurant uuid, p_action text, p_content jsonb)` | NO | SI | SI | Identità e perimetro dati |
| `gooddiner_venue_reviews(p_action text, p_payload jsonb)` | NO | SI | SI | Identità e perimetro dati |
| `issue_guest_qr()` | NO | SI | SI | Identità e perimetro dati |
| `issue_shared_dinerpass_qr()` | NO | SI | SI | Consenso, revoca e isolamento |
| `marketing_customer(p_action text, p_restaurant uuid)` | NO | SI | SI | Identità e perimetro dati |
| `marketing_directory(p_query text)` | NO | SI | SI | Identità e perimetro dati |
| `marketing_merchant(p_action text, p_restaurant uuid, p_request uuid, p_logo text, p_photo text)` | NO | SI | SI | Titolarità e autorizzazione sede |
| `marketing_partner(p_action text, p_restaurant uuid, p_publish boolean, p_reward text)` | NO | SI | SI | Titolarità e autorizzazione sede |
| `marketing_rewards(p_action text, p_restaurant uuid, p_key text)` | NO | SI | SI | Titolarità e autorizzazione sede |
| `marketing_rewards_operator(p_action text, p_payload jsonb)` | NO | SI | SI | Ruolo operatore e MFA |
| `my_booking_reputation_accesses()` | NO | SI | SI | Consenso, revoca e isolamento |
| `my_dinerpass_artwork(p_code text, p_revision uuid)` | NO | SI | SI | Identità e perimetro dati |
| `my_dinerpass_collection()` | NO | SI | SI | Identità e perimetro dati |
| `my_privacy_choices()` | NO | SI | SI | Diritti, accesso e contestazione |
| `my_reputation_accesses()` | NO | SI | SI | Identità e perimetro dati |
| `my_review_eligibility()` | NO | SI | SI | Identità e perimetro dati |
| `my_review_reward_progress()` | NO | SI | SI | Identità e perimetro dati |
| `publish_guest_review(p_visit_id uuid, p_rating integer, p_comment text)` | NO | SI | SI | Titolarità e autorizzazione sede |
| `read_booking_reputation(p_booking_id uuid)` | NO | SI | SI | Consenso, revoca e isolamento |
| `read_shared_dinerpass_reviews(p_visit_id uuid)` | NO | SI | SI | Consenso, revoca e isolamento |
| `record_review_adult_check(p_customer uuid, p_verified boolean, p_method text)` | NO | SI | SI | Ruolo operatore e MFA |
| `revoke_dinerpass_sharing()` | NO | SI | SI | Consenso, revoca e isolamento |
| `select_my_dinerpass(p_code text)` | NO | SI | SI | Identità e perimetro dati |
| `set_booking_reputation_choice(p_booking_id uuid, p_allow boolean, p_notice_version text)` | NO | SI | SI | Consenso, revoca e isolamento |
| `set_my_review_consent(p_allow boolean, p_notice_version text)` | NO | SI | SI | Identità e perimetro dati |
| `set_my_sharing_preference(p_requested boolean)` | NO | SI | SI | Consenso, revoca e isolamento |
| `void_guest_visit(p_visit_id uuid, p_reason text)` | NO | SI | SI | Titolarità e autorizzazione sede |

## Gate successivo
Ogni firma deve essere provata su DB isolato con utente A/B, sede A/B, sessione non confermata, operatore non autorizzato e autorizzazione revocata. Le funzioni multi-azione richiedono un test per ciascuna azione, inclusi input malformati e identificatori altrui. Non revocare indiscriminatamente EXECUTE: rischia di interrompere le funzioni operative. Verificare anche RPC invoker e helper privati, non compresi nelle 44. Valutare MFA effettiva per operazioni Studio, password compromesse e disponibilità del piano. Le query privacy devono restare limitate all'interessato; verificare report, paginazione, sessione cambiata durante export, ed esclusione dei token. Nessuna attestazione di assenza di vulnerabilità.
