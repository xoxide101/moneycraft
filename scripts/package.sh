#!/usr/bin/env bash
# Build downloads/<app>.zip for every folder in apps/.
#
# Each zip unpacks to a single self-contained folder, with no git metadata, no
# node_modules, no local credentials and no old packages inside.

set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/downloads"
mkdir -p "$out"

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT

pack() {
  local app="$1"
  rm -rf "${stage:?}/$app"
  rsync -a \
    --exclude '.git' \
    --exclude 'node_modules' \
    --exclude '*.zip' \
    --exclude '.DS_Store' \
    --exclude 'moneycraft.account.php' \
    --exclude 'data' \
    --exclude 'build' \
    "$root/apps/$app/" "$stage/$app/"
  rm -f "$out/$app.zip"
  (cd "$stage" && zip -qr "$out/$app.zip" "$app")
  echo "packaged apps/$app -> downloads/$app.zip"
}

for dir in "$root"/apps/*/; do
  pack "$(basename "$dir")"
done
