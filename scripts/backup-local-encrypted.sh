#!/usr/bin/env bash
# Run only on an owner-controlled device with a trusted Supabase CLI and GPG.
# No restore, upload, scheduling or changes to remote DB. No secrets in arguments.
set -euo pipefail
umask 077
die(){ printf '%s\n' "$*" >&2; exit 1; }
[[ $# == 3 ]] || die 'Usage: bash scripts/backup-local-encrypted.sh <production|qa> <private-encrypted-volume-directory> <GPG-fingerprint>'
case "$1" in
  production) ref=ixczkhmvbjszgmlqznlk ;;
  qa) ref=mjyrzssdsxojbbahaome ;;
  *) die 'Choose production or qa explicitly.' ;;
esac
env_name=$1
[[ "$3" =~ ^[0-9A-Fa-f]{40}$ ]] || die 'Use a verified full GPG public-key fingerprint.'
recipient=$3
for cmd in supabase gpg tar python3 git; do command -v "$cmd" >/dev/null || die "Missing prerequisite: $cmd"; done
[[ -d "$2" ]] || die 'Destination must already exist on an encrypted volume.'
dest=$(cd "$2" && pwd -P)
root=$(git rev-parse --show-toplevel 2>/dev/null) || die 'Run from the GoodDiner checkout.'
if git -C "$dest" rev-parse --is-inside-work-tree >/dev/null 2>&1; then die 'Destination must not be inside any Git working tree.'; fi
case "$dest/" in "$root/"*) die 'Destination must be outside the repository.';; esac
python3 - "$dest" <<'PY'
import os, stat, sys
p=sys.argv[1]
s=os.stat(p)
if s.st_uid != os.getuid() or stat.S_IMODE(s.st_mode) & 0o077:
    raise SystemExit("Destination must be owned by you and mode 0700 (or stricter).")
PY
gpg --batch --list-keys "$recipient" >/dev/null 2>&1 || die 'Recipient key not available locally.'
help=$(supabase db dump --help)
[[ "$help" == *"--remote"* && "$help" == *"--use-copy"* ]] || die 'Install current Supabase CLI supporting --remote and --use-copy.'
printf 'Confirm %s (%s), local encrypted volume, verified recipient and no concurrent schema migration. Type %s: ' "$env_name" "$ref" "$ref" >&2
IFS= read -r consent
[[ "$consent" == "$ref" ]] || die 'Cancelled; no backup created.'
work=$(mktemp -d "$dest/.gd-backup.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir "$work/plain"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
supabase db dump --remote="$ref" --role-only --file "$work/plain/roles.sql"
supabase db dump --remote="$ref" --file "$work/plain/schema.sql"
supabase db dump --remote="$ref" --data-only --use-copy -x storage.buckets_vectors -x storage.vector_indexes --file "$work/plain/data.sql"
python3 - "$work/plain" "$ref" "$stamp" <<'PY'
import hashlib, json, pathlib, sys
root=pathlib.Path(sys.argv[1])
files={}
for name in ("roles.sql","schema.sql","data.sql"):
    p=root/name
    if not p.is_file() or p.stat().st_size==0:
        raise SystemExit("Missing or empty dump: "+name)
    with p.open("rb") as f: digest=hashlib.file_digest(f,"sha256").hexdigest()
    files[name]={"bytes":p.stat().st_size,"sha256":digest}
(root/"manifest.json").write_text(json.dumps({"project_ref":sys.argv[2],"utc":sys.argv[3],"format":"supabase-cli-logical-parts-v1","files":files},indent=2)+"\n")
PY
tar -C "$work/plain" -cf - manifest.json roles.sql schema.sql data.sql | gpg --batch --encrypt --recipient "$recipient" --output "$work/backup.tar.gpg"
[[ -s "$work/backup.tar.gpg" ]] || die 'Encryption failed.'
# Atomic no-clobber publication of ciphertext; same filesystem, no plaintext copy.
out="$dest/gooddiner-$env_name-$stamp.tar.gpg"
ln "$work/backup.tar.gpg" "$out" || die 'Could not create unique archive.'
printf 'Encrypted archive created locally: %s\n' "$out"
printf 'Not a verified restore. Run the offline verifier with your private key; follow the existing release runbook.\n'
