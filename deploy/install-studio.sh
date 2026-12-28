#!/bin/bash
set -euo pipefail
umask 022
cd /var/www/tobilawson.com
test "$(id -u)" = 0 || { echo 'Run from the root web terminal.'; exit 1; }
test -r /etc/tobi-debt.env && grep -q '^DEBT_SUPABASE_KEY=' /etc/tobi-debt.env && grep -q '^DEBT_SUPABASE_URL=' /etc/tobi-debt.env ||
  { echo 'Configure the existing debt archive first.'; exit 1; }
id -u tobi-debt >/dev/null
apt-get update
apt-get install -y poppler-utils unzip clamav clamav-freshclam
systemctl enable --now clamav-freshclam
node scripts/public-modes.mjs
for file in scripts/debt-inbox.mjs scripts/nbs.mjs; do
  sudo -u tobi-debt node --check "$file"
done
install -m 0644 deploy/debt-inbox.{service,timer} deploy/debt-nbs.{service,timer} /etc/systemd/system/
systemctl daemon-reload
if ! sudo -u tobi-debt clamscan --no-summary scripts/nbs.mjs; then
  echo 'Check journalctl -u clamav-freshclam -n 20 --no-pager. Once signatures are ready rerun bash deploy/install-studio.sh'
  exit 1
fi
systemctl enable --now debt-inbox.timer debt-nbs.timer
systemctl list-timers --all --no-pager 'debt*'
systemctl start debt-nbs.service
systemctl start debt-inbox.service
journalctl -u debt-nbs.service -u debt-inbox.service -n 20 --no-pager
