#!/usr/bin/env bash
# Copy each shared library into the apps that use it.
#
# Source of truth: libs/<lib>/<lib>.js
# Vendored copy:   apps/<app>/js/vendor/<lib>.js
#
# Apps import "../vendor/<lib>.js" (or "./vendor/...") so every app folder stays
# self-contained and can be zipped on its own.

set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"

vendor() {
  local app="$1" lib="$2"
  local from="$root/libs/$lib/$lib.js"
  local to="$root/apps/$app/js/vendor/$lib.js"

  if [ ! -f "$from" ]; then
    echo "missing library: $from" >&2
    exit 1
  fi

  mkdir -p "$(dirname "$to")"
  cp "$from" "$to"
  echo "vendored $lib -> apps/$app/js/vendor/$lib.js"
}

# libs used by each app
vendor wbcraft sketch
