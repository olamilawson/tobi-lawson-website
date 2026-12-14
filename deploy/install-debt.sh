#!/bin/bash
set -eu
umask 022
cd /var/www/tobilawson.com
command -v curl >/dev/null
command -v pdftotext >/dev/null || { echo 'Install poppler-utils before enabling PDF extraction.'; exit 1; }
id -u tobi-debt >/dev/null 2>&1 || useradd --system --user-group --home-dir /var/lib/tobi-debt --shell /usr/sbin/nologin tobi-debt
install -d -m 0755 -o tobi-debt -g tobi-debt debt/live
install -d -m 0700 -o tobi-debt -g tobi-debt /var/lib/tobi-debt
sudo -u tobi-debt /usr/bin/env node --input-type=module -e "await import('./scripts/debt-feeds.mjs')"
install -m 0644 deploy/debt.service deploy/debt.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now debt.timer
systemctl start --no-block debt.service
systemctl list-timers debt.timer
