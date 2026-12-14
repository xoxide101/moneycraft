#!/usr/bin/env bash
# Build one zip for each app, plus the shared tools and the download page.
#
# Every zip name holds the app version and the git revision, for example
# downloads/syncraft-v1-d558c43.zip. A "latest" copy is made too, so a link to
# downloads/<app>-latest.zip always follows the newest build. Older versioned
# zips stay in downloads/.
#
# Each zip unpacks to a single folder, with no git metadata, no node_modules,
# no local credentials, no old packages and no build output inside. The folder
# holds a REVISION file with the version, the revision, the branch and the
# build time. The app keeps its own copy of every shared tool in js/vendor.

set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/downloads"
rev="$(git -C "$root" rev-parse --short HEAD 2>/dev/null || echo local)"
branch="$(git -C "$root" rev-parse --abbrev-ref HEAD 2>/dev/null || echo local)"
built="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
mkdir -p "$out"

version_of() {
  local app="$1" version=""
  case "$app" in
    syncraft)   version="$(sed -n '1s/^Syncraft v//p' "$root/apps/syncraft/VERSION")" ;;
    netcraft)   version="$(sed -n '1s/^NetCraft v//p' "$root/apps/netcraft/VERSION")" ;;
    moneycraft) version="$(sed -n 's/^Version \([0-9][0-9.]*[0-9]\).*/\1/p' "$root/apps/moneycraft/README.md" | head -n 1)" ;;
    wbcraft)    version="$(sed -n "s/^ *version: '\([0-9][0-9.]*\)',.*/\1/p" "$root/apps/wbcraft/js/commands.js" | head -n 1)" ;;
    *)          version="" ;;
  esac
  printf '%s' "${version:-0}"
}

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
rows="$stage/rows.json"
: > "$rows"

pack() {
  local app="$1" version="$2"
  local name="$app-v$version-$rev"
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

  cat > "$stage/$app/REVISION" <<EOF
app: $app
version: $version
revision: $rev
branch: $branch
built: $built
EOF

  rm -f "$out/$name.zip"
  (cd "$stage" && zip -qr "$out/$name.zip" "$app")
  cp "$out/$name.zip" "$out/$app-latest.zip"

  local bytes sha
  bytes="$(stat -c %s "$out/$name.zip")"
  sha="$(sha256sum "$out/$name.zip" | cut -d' ' -f1)"
  printf '{"app":"%s","version":"%s","revision":"%s","branch":"%s","built":"%s","file":"%s","latest":"%s","bytes":%s,"sha256":"%s"}\n' \
    "$app" "$version" "$rev" "$branch" "$built" "$name.zip" "$app-latest.zip" "$bytes" "$sha" >> "$rows"
  echo "packaged apps/$app -> downloads/$name.zip"
}

for dir in "$root"/apps/*/; do
  app="$(basename "$dir")"
  [ -d "$dir" ] || continue
  pack "$app" "$(version_of "$app")"
done

# The unified tools: the shared libraries and the scripts that build every
# app. Each app zip already carries its own vendored copy, so the app works
# alone. This bundle is for a new app, or to build the same zips again.
tools="$stage/craft-tools"
mkdir -p "$tools"
cp -R "$root/libs" "$root/scripts" "$tools/"
cp "$root/README.md" "$tools/"
cat > "$tools/TOOLS.md" <<EOF
# Craft tools

The shared parts of the Craft apps, revision $rev, built $built.

- libs/sketch/     the hand-drawn geometry kit, vendored into the apps that use it
- scripts/sync-libs.sh   copy a library into apps/<app>/js/vendor/
- scripts/package.sh     build downloads/<app>-v<version>-<revision>.zip
- scripts/builds.html    the download page, copied to downloads/index.html
- README.md        the rules of the workspace

Every app zip already holds its own js/vendor copy, so this bundle is only for
a new app or for a fresh build.
EOF
rm -f "$out/craft-tools-$rev.zip"
(cd "$stage" && zip -qr "$out/craft-tools-$rev.zip" craft-tools)
cp "$out/craft-tools-$rev.zip" "$out/craft-tools-latest.zip"

tools_bytes="$(stat -c %s "$out/craft-tools-$rev.zip")"
tools_sha="$(sha256sum "$out/craft-tools-$rev.zip" | cut -d' ' -f1)"

{
  printf '{\n  "revision": "%s",\n  "branch": "%s",\n  "built": "%s",\n  "apps": [\n' "$rev" "$branch" "$built"
  paste -sd, "$rows"
  printf '\n  ],\n  "tools": {"revision": "%s", "built": "%s", "file": "%s", "latest": "%s", "bytes": %s, "sha256": "%s"}\n}\n' \
    "$rev" "$built" "craft-tools-$rev.zip" "craft-tools-latest.zip" "$tools_bytes" "$tools_sha"
} > "$out/builds.json"

cp "$root/scripts/builds.html" "$out/index.html"
echo "packaged shared tools -> downloads/craft-tools-$rev.zip"
echo "wrote downloads/index.html and downloads/builds.json (revision $rev)"

# Keep downloads/ small. The page links only the newest zip of each app and its
# latest copy, so every older versioned zip goes. A plain <app>.zip from an old
# build stays, in case an outside link points to it.
prune() {
  local app zip newest
  for app in $(ls "$out" | sed -n 's/^\(.*\)-latest\.zip$/\1/p' | sort -u); do
    newest="$(ls -t "$out/$app"-v*.zip 2>/dev/null | head -n 1 || true)"
    for zip in "$out/$app"-*.zip; do
      case "$zip" in
        *-latest.zip) continue ;;
        "$newest") continue ;;
      esac
      [ -f "$zip" ] && rm -f "$zip"
    done
  done
  echo "kept the newest zip of each app in downloads/ ($(du -sh "$out" | cut -f1))"
}

prune
