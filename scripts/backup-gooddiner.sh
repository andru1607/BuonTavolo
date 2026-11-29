#!/usr/bin/env bash
# GoodDiner logical backup. Run ONLY on an authorized private computer.
set -euo pipefail
umask 077
for cmd in supabase age tar shasum; do command -v "$cmd" >/dev/null || { echo "Missing: $cmd" >&2; exit 1; }; done
: "${GD_BACKUP_DIR:?Set GD_BACKUP_DIR to a private off-site folder, not a Git repository}"
: "${GD_AGE_RECIPIENT:?Set GD_AGE_RECIPIENT to your age public recipient}"
[[ "$GD_AGE_RECIPIENT" == age1* ]] || { echo 'Invalid age recipient' >&2; exit 1; }
if [[ -z "${GD_DB_URL:-}" ]]; then read -rsp 'GoodDiner session-pooler database URL: ' GD_DB_URL; echo; fi
case "$GD_DB_URL" in
  *postgres.ixczkhmvbjszgmlqznlk@*.pooler.supabase.com:5432/postgres*|*postgres.ixczkhmvbjszgmlqznlk:*@*.pooler.supabase.com:5432/postgres*|*db.ixczkhmvbjszgmlqznlk.supabase.co:5432/postgres*) ;;
  *) echo 'Refused: URL must identify GoodDiner, use session pooler port 5432 or direct connection.' >&2; exit 1 ;;
esac
mkdir -p "$GD_BACKUP_DIR"
dest="$(cd "$GD_BACKUP_DIR" && pwd -P)"
if command -v git >/dev/null && git -C "$dest" rev-parse --is-inside-work-tree >/dev/null 2>&1; then echo 'Refused: backup destination is inside a Git repository' >&2; exit 1; fi
tmp="$(mktemp -d)"; out=""; trap 'rm -rf "$tmp"; if [[ -n "$out" ]]; then rm -f "$out"; fi; unset GD_DB_URL' EXIT
supabase db dump --db-url "$GD_DB_URL" -f "$tmp/roles.sql" --role-only
supabase db dump --db-url "$GD_DB_URL" -f "$tmp/schema.sql"
supabase db dump --db-url "$GD_DB_URL" -f "$tmp/data.sql" --data-only --use-copy -x storage.buckets_vectors -x storage.vector_indexes
unset GD_DB_URL
(cd "$tmp"; test -s schema.sql; test -s data.sql; shasum -a 256 roles.sql schema.sql data.sql > SHA256SUMS)
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
final="$dest/gooddiner-$stamp.tar.age"
out="$final.partial"
tar -C "$tmp" -cf - roles.sql schema.sql data.sql SHA256SUMS | age -r "$GD_AGE_RECIPIENT" -o "$out"
test -s "$out"; mv "$out" "$final"; out=""
echo "Encrypted backup: $final"
echo 'Copy to approved private off-site storage; verify by decrypting and restoring to an isolated target. Do not upload to GitHub.'
