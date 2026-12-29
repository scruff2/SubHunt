#!/usr/bin/env bash
# Deploy the committed code to https://buracao.com/subhunt/.
# Only SubHunt restarts, but that ends any SubHunt match in progress.
set -euo pipefail
cd "$(dirname "$0")/.."
TARGET=${DEPLOY_HOST:-buracao}
APP=/opt/subhunt/app

if [ -n "$(git status --porcelain)" ] && [ "${ALLOW_DIRTY:-}" != 1 ]; then
  echo "There are uncommitted changes. Commit them first (or run with ALLOW_DIRTY=1)." >&2
  exit 1
fi

echo "== Testing"
npm test --silent >/dev/null

echo "== Copying to $TARGET:$APP"
tar -cz server shared public package.json package-lock.json | ssh "$TARGET" "set -euo pipefail
  rm -rf $APP/.new && mkdir $APP/.new && tar -xz -C $APP/.new
  cd $APP
  if ! cmp -s .new/package-lock.json .installed-lock; then
    cp .new/package.json .new/package-lock.json .
    npm ci --omit=dev --no-audit --no-fund --no-update-notifier --loglevel=error
    cp package-lock.json .installed-lock
  fi
  for d in server shared public; do rm -rf \$d; mv .new/\$d \$d; done
  mv .new/package.json .new/package-lock.json . && rmdir .new"

echo "== Restarting"
ssh "$TARGET" 'sudo systemctl restart subhunt
  for i in $(seq 1 30); do
    curl -fs http://127.0.0.1:3020/healthz && exit 0
    sleep 0.5
  done
  echo "The game did not come back up:" >&2
  sudo journalctl -u subhunt -n 30 --no-pager >&2
  exit 1'
echo
node --input-type=module -e 'for (const page of ["subhunt/", "battleship/", "healthz"]) {
  const r = await fetch("https://buracao.com/" + page);
  if (!r.ok) { console.error(`https://buracao.com/${page} answered ${r.status}`); process.exitCode = 1; }
}'
echo "== Live at https://buracao.com/subhunt/ (and the other two games are still up)"
