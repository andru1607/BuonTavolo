#!/bin/sh
# iSH/Alpine ash; no stored credentials; run interactively.
set -eu
set -o pipefail
umask 077
localdir="$HOME/gooddiner-backups"
cloud=/mnt/backup
probe=QA-20261227-020935.gpg
mkdir -p "$localdir"
cmp "$localdir/$probe" "$cloud/$probe" || { echo 'Cartella iCloud non montata o diversa: rimontarla prima.' >&2; exit 1; }
if [ "${1:-}" = copy ]; then
  f=PROD-20261227-022759.gpg
else
  export PGSSLMODE=verify-full
  export PGSSLROOTCERT="$HOME/.postgresql/root.crt"
  export PGCONNECT_TIMEOUT=15
  f=PROD-$(date -u +%Y%m%d-%H%M%S).gpg
  [ ! -e "$localdir/$f" ] && [ ! -e "$cloud/$f" ] || exit 1
  d=$(mktemp -d)
  trap 'rm -f "$d/backup.gpg"; rmdir "$d"' EXIT
  printf 'Password cifratura: '; IFS= read -rs key </dev/tty; echo
  printf 'Conferma: '; IFS= read -rs confirm </dev/tty; echo
  [ "${#key}" -ge 20 ] || { echo 'ERRORE: meno di 20 caratteri'; exit 1; }
  [ "$key" = "$confirm" ] || { echo 'ERRORE: password diverse'; exit 1; }
  unset confirm
  pg_dump -h aws-0-eu-central-1.pooler.supabase.com -p 5432 \
    -U postgres.ixczkhmvbjszgmlqznlk -d postgres -W -Fc \
    -n public -n gd_private -n gd_studio_private -n auth -n supabase_migrations \
    --lock-wait-timeout=5000 |
    gpg --batch --pinentry-mode loopback --no-symkey-cache --passphrase-fd 3 \
      --symmetric --cipher-algo AES256 -o "$d/backup.gpg" 3<<EOF
$key
EOF
  gpg --batch --pinentry-mode loopback --no-symkey-cache --passphrase-fd 3 \
    --decrypt "$d/backup.gpg" 3<<EOF | pg_restore -f /dev/null
$key
EOF
  unset key
  mv "$d/backup.gpg" "$localdir/$f"
fi
[ -s "$localdir/$f" ]
cp -n "$localdir/$f" "$cloud/$f"
cmp "$localdir/$f" "$cloud/$f"
echo "PASS: copia locale e iCloud identiche: $f"
echo 'Verificare sincronizzazione iCloud nell’app File. Nessun archivio precedente eliminato.'
