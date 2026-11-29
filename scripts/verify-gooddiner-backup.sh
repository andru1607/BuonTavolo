#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${GD_AGE_IDENTITY:?Set path to the private age identity (kept separate from backups)}"
archive="${1:?Pass encrypted backup path}"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
age -d -i "$GD_AGE_IDENTITY" "$archive" > "$tmp/backup.tar"
# Only expected regular file paths from our own trusted archive.
for f in roles.sql schema.sql data.sql SHA256SUMS; do tar -xOf "$tmp/backup.tar" "$f" > "$tmp/$f"; done
(cd "$tmp"; shasum -a 256 -c SHA256SUMS)
echo 'Encryption, integrity and archive contents verified. This is NOT a database restore.'
if [[ "${2:-}" == '--extract-for-isolated-restore' ]]; then
 : "${GD_RESTORE_DIR:?Set private empty directory for temporary plaintext restore files}"
 mkdir -p "$GD_RESTORE_DIR"; [[ -z "$(ls -A "$GD_RESTORE_DIR")" ]] || { echo 'Restore directory must be empty' >&2; exit 1; }
 chmod 700 "$GD_RESTORE_DIR"
 cp "$tmp/roles.sql" "$tmp/schema.sql" "$tmp/data.sql" "$GD_RESTORE_DIR/"
 echo 'Use official Supabase isolated restore procedure. Never restore on production. Delete plaintext after test.'
fi
