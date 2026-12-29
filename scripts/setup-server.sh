#!/usr/bin/env bash
# One-time (and safe to re-run) setup of SubHunt on the Buracao server.
# Adds a service and one Caddy file of its own. Nothing belonging to Buracao or
# Battleship is edited. If Caddy rejects the new file, it is taken out again.
set -euo pipefail
cd "$(dirname "$0")/.."
TARGET=${DEPLOY_HOST:-buracao}

tar -c deploy | ssh "$TARGET" 'set -euo pipefail
  tmp=$(mktemp -d)
  trap "rm -rf $tmp" EXIT
  tar -x -C "$tmp"
  conf=/etc/caddy/Caddyfile
  mine=/etc/caddy/buracao.com.d/subhunt.caddy
  grep -q "import /etc/caddy/buracao.com.d/" "$conf" || { echo "$conf does not import /etc/caddy/buracao.com.d/, so nothing was changed." >&2; exit 1; }
  if ! systemctl is-active -q subhunt && ss -ltnH "sport = :3020" | grep -q .; then echo "Something else already uses port 3020, so nothing was changed." >&2; exit 1; fi

  sudo install -d -o ubuntu -g ubuntu -m 0755 /opt/subhunt /opt/subhunt/app
  sudo install -m 0644 "$tmp/deploy/subhunt.service" /etc/systemd/system/subhunt.service
  sudo systemctl daemon-reload
  sudo systemctl enable subhunt

  [ ! -f "$mine" ] || cp "$mine" "$tmp/old.caddy"
  sudo install -m 0644 "$tmp/deploy/subhunt.caddy" "$mine"
  if ! caddy validate --adapter caddyfile --config "$conf" >"$tmp/log" 2>&1 || ! sudo systemctl reload caddy; then
    cat "$tmp/log" >&2
    if [ -f "$tmp/old.caddy" ]; then sudo install -m 0644 "$tmp/old.caddy" "$mine"; else sudo rm -f "$mine"; fi
    sudo systemctl reload caddy || true
    echo "Caddy did not accept the change; the previous configuration is back." >&2
    exit 1
  fi'
echo "Server ready. Now run: npm run deploy"
