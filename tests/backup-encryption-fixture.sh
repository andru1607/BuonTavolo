#!/usr/bin/env bash
# No network, credentials, production data or actual Supabase CLI calls.
set -euo pipefail
umask 077
root=$(git rev-parse --show-toplevel)
tmp=$(mktemp -d)
trap 'gpgconf --kill gpg-agent >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
mkdir "$tmp/gnupg" "$tmp/bin" "$tmp/vault"
export GNUPGHOME="$tmp/gnupg"
gpg --batch --pinentry-mode loopback --passphrase '' --quick-generate-key 'GoodDiner synthetic fixture' rsa2048 encr 1d >/dev/null 2>&1
fpr=$(gpg --batch --with-colons --list-keys | awk -F: '$1=="fpr"{print $10;exit}')
cat > "$tmp/bin/supabase" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1" == db && "$2" == dump ]] || exit 5
shift 2
if [[ "$1" == --help ]]; then echo '--remote --use-copy';exit 0;fi
[[ "$1" == --remote=mjyrzssdsxojbbahaome ]] || exit 6
case "$*" in *--data-only*) [[ "${FAIL_DATA:-0}" == 0 ]] || exit 7;; esac
while [[ $# -gt 0 ]]; do
  if [[ "$1" == --file ]]; then printf '%s\n' 'SELECT 42; -- synthetic fixture only' > "$2";exit 0;fi
  shift
done
exit 8
SH
chmod 700 "$tmp/bin/supabase"
export PATH="$tmp/bin:$PATH"
cd "$root"
printf 'mjyrzssdsxojbbahaome\n' | bash scripts/backup-local-encrypted.sh qa "$tmp/vault" "$fpr"
archive=$(find "$tmp/vault" -name '*.tar.gpg' -type f)
[[ -n "$archive" ]]
gpg --batch --decrypt "$archive" | python3 scripts/verify-backup-stream.py qa
[[ $(find "$tmp/vault" -type f | wc -l) == 1 ]]
# An intact archive from the wrong project must still be rejected.
if gpg --batch --decrypt "$archive" | python3 scripts/verify-backup-stream.py production; then exit 14;fi
if gpg --batch --decrypt "$archive" | python3 scripts/verify-backup-stream.py; then exit 15;fi
# Failed data dump must not leave new ciphertext or plaintext.
if printf 'mjyrzssdsxojbbahaome\n' | FAIL_DATA=1 bash scripts/backup-local-encrypted.sh qa "$tmp/vault" "$fpr"; then exit 9;fi
[[ $(find "$tmp/vault" -type f | wc -l) == 1 ]]
# Cancelled source confirmation, wrong target and repository destination must fail closed.
if printf 'wrong\n' | bash scripts/backup-local-encrypted.sh qa "$tmp/vault" "$fpr"; then exit 10;fi
if bash scripts/backup-local-encrypted.sh wrong "$tmp/vault" "$fpr"; then exit 11;fi
if bash scripts/backup-local-encrypted.sh qa "$root" "$fpr"; then exit 12;fi
# Truncated ciphertext must fail with pipefail; do not retain decrypted output.
head -c 100 "$archive" > "$tmp/truncated.gpg"
if gpg --batch --decrypt "$tmp/truncated.gpg" | python3 scripts/verify-backup-stream.py qa; then exit 13;fi
echo 'BACKUP_FIXTURE_PASS: real GPG encryption/decryption, integrity, failed dump, wrong target, cancellation and repository guard; stub CLI only'
