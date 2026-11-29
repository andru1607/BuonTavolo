-- No SQL NULL can satisfy the backup evidence requirement.
alter table gd_private.visit_booking_retention_release add constraint gd_visit_booking_backup_evidence_required check(not enabled or (backup_verified_at is not null and backup_evidence is not null and char_length(btrim(backup_evidence))>=10));
