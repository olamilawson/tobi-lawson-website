#!/usr/bin/env bash
# Run prepare first. Redirect only after testing a real sign-in.
set -euo pipefail
umask 022
cd /var/www/tobilawson.com
[[ $EUID == 0 ]] || { echo 'Run in the root VPS terminal.'; exit 1; }
domain=studio.tobilawson.com
config=/etc/nginx/conf.d/tobi-studio.conf
acme=/var/lib/tobi-studio-acme
backup=$(mktemp -d /var/backups/tobi-studio.XXXXXXXX)
nginx -t
# Roll back only this invocation's edit on invalid configuration or failed checks.
watch_file(){
  target=$1
  if [[ -f $target ]]; then cp -p "$target" "$backup/original"; fi
  trap 'if [[ -f $backup/original ]]; then cp -p "$backup/original" "$target"; else rm -f "$config"; fi; nginx -t && systemctl reload nginx; echo "Reverted configuration change."' ERR
}
reload(){ nginx -t && systemctl reload nginx; }
# A successful reload can return while the old workers still serve requests.
check_redirect(){
  local url="https://tobilawson.com/$1" result attempt
  for attempt in {1..6}; do
    if result=$(curl -q -sS --max-time 5 -o /dev/null -w '%{http_code} %{redirect_url}' "$url") &&
       [[ $result == "302 https://$domain/" ]]; then
      echo "$url -> $result"
      return 0
    fi
    echo "$url expected 302 https://$domain/ but got ${result:-no response} (attempt $attempt/6)" >&2
    if (( attempt < 6 )); then sleep 1; fi
  done
  return 1
}
check_studio(){
  curl -fsS "https://$domain/" | grep -F 'src="/admin.js?v=4.0"' >/dev/null || return 1
  for path in admin.js studio.js studio-data.js prose-editor.js content-store.js content-schema.js supabase.js studio.css debt/live/monitor.json; do
    curl -fsS "https://$domain/$path" -o /dev/null || return 1
  done
}
case "${1:-}" in
prepare)
  command -v certbot >/dev/null || { apt-get update && apt-get install -y certbot; }
  if [[ ! -f $config ]] && nginx -T 2>/dev/null | grep -E 'server_name .*studio\.tobilawson\.com[ ;]' >/dev/null; then
    echo "A Studio host already exists. Check the active server block before continuing."; exit 1
  fi
  install -d -m 0755 "$acme"
  watch_file "$config"
  if [[ ! -f /etc/letsencrypt/live/$domain/fullchain.pem ]]; then
    cat > "$config" <<'HTTP'
server {
    listen 80;
    listen [::]:80;
    server_name studio.tobilawson.com;
    location ^~ /.well-known/acme-challenge/ { root /var/lib/tobi-studio-acme; }
    location / { return 404; }
}
HTTP
    reload
    certbot certonly --webroot -w "$acme" --cert-name "$domain" -d "$domain" --deploy-hook 'systemctl reload nginx'
  fi
  install -m 0644 deploy/studio-host.conf "$config"
  reload
  check_studio
  trap - ERR
  echo "Test https://studio.tobilawson.com/ and check old browser drafts before running activate."
  ;;
activate|restore)
  if [[ $1 == activate ]]; then check_studio; fi
  # Restrict changes to the named site's active Ubuntu virtual host.
  candidates=()
  for site in /etc/nginx/sites-enabled/*; do
    if [[ -f $site ]] && grep -Eq '^[[:space:]]*server_name[[:space:]]+([^;]*[[:space:]])?tobilawson\.com[ ;]' "$site"; then
      candidates+=("$(realpath "$site")")
    fi
  done
  [[ ${#candidates[@]} == 1 ]] || { echo "Could not uniquely identify the public vhost. Nothing changed."; exit 1; }
  watch_file "${candidates[0]}"
  python3 - "$target" "$1" <<'PY'
import sys, pathlib, re
path=pathlib.Path(sys.argv[1])
text=path.read_text()
rule=r'    if ($uri ~* "^/admin(/.*|\.html)?$") { return 302 https://studio.tobilawson.com/; } # tobi-studio'
text=text.replace(rule+'\n','')
lines=text.splitlines(keepends=True)
if sys.argv[2]=='activate':
    found=False
    for i,line in enumerate(lines):
        m=re.fullmatch(r'\s*server_name\s+([^;]+);\s*(?:#.*)?',line.strip())
        if m and 'tobilawson.com' in m[1].split():
            lines[i]=line.rstrip('\n')+'\n'+rule+'\n'
            found=True
    if not found: raise SystemExit('No matching public server name')
path.write_text(''.join(lines))
PY
  reload
  curl -fsS https://tobilawson.com/ -o /dev/null
  if [[ $1 == activate ]]; then
    for path in admin admin/ admin.html admin/index.html; do
      check_redirect "$path"
    done
  fi
  trap - ERR
  echo "Finished $1. Previous nginx configuration saved at $backup/original."
  ;;
*) echo 'Use prepare, activate or restore.'; exit 2;;
esac
