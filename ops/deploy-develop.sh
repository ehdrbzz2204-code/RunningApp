#!/bin/bash
# Installed on the test EC2 as a root-owned systemd service.
set -Eeuo pipefail
umask 022
root=/opt/runningapp-deploy
node=/opt/node-v24.22.0-linux-x64/bin/node
repo="$root/source.git"
live=/opt/runningapp-live
mkdir -p "$root/releases"
if [[ ! -d "$repo" ]]; then git init --bare -q "$repo"; fi
git --git-dir="$repo" fetch --quiet --depth=1 https://github.com/ehdrbzz2204-code/RunningApp.git refs/heads/develop
rev=$(git --git-dir="$repo" rev-parse FETCH_HEAD)
release="$root/releases/$rev"
previous=$(readlink -f "$live")
[[ "$release" != "$previous" ]] || exit 0
if [[ -f "$root/checked" && $(cat "$root/checked") == "$rev" ]]; then exit 0; fi
# Skip Android-only changes without restarting the API.
active_rev=${previous##*/}
if [[ "$active_rev" =~ ^[0-9a-f]{40}$ ]] && git --git-dir="$repo" cat-file -e "$active_rev^{commit}" 2>/dev/null; then
  if git --git-dir="$repo" diff --quiet "$active_rev" "$rev" -- backend mission; then
    echo "$rev" > "$root/checked"
    exit 0
  fi
fi
stage=$(mktemp -d "$root/candidate.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
git --git-dir="$repo" archive "$rev" backend mission react-native-app | tar -xf - -C "$stage"
chmod 755 "$stage"
# The tests start their own API and temporary SQLite database.
systemd-run --quiet --wait --pipe --collect -p DynamicUser=yes -p PrivateTmp=yes \
  -p PrivateNetwork=yes -p ProtectSystem=strict -p ProtectHome=yes -p NoNewPrivileges=yes \
  -p 'InaccessiblePaths=/etc/runningapp /var/lib/runningapp' -p "WorkingDirectory=$stage" \
  "$node" --test "$stage"/backend/*.test.mjs "$stage"/mission/*.test.mjs
if [[ ! -d "$release" ]]; then
  mkdir "$release"
  mv "$stage/backend" "$stage/mission" "$release/"
fi
install -d -m 700 /var/backups/runningapp
"$node" --input-type=module -e 'import {DatabaseSync,backup} from "node:sqlite"; const db=new DatabaseSync(process.argv[1],{readOnly:true}); await backup(db,process.argv[2]); db.close()' /var/lib/runningapp/runs.db "/var/backups/runningapp/pre-$rev.db"
switch_to() {
  ln -sfn "$1" "$root/next"
  mv -Tf "$root/next" "$live"
  systemctl restart runningapp
}
if switch_to "$release"; then
  for _ in {1..15}; do
    if [[ $(curl -s --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/assessment) == 401 ]]; then
      echo "Deployed develop $rev"
      exit 0
    fi
    sleep 1
  done
fi
switch_to "$previous"
echo "Startup failed for $rev; restored previous code" >&2
exit 1