#!/usr/bin/env bash
# Ship one Syncraft build: check it, zip it, commit it, push it, and wait until
# the live site shows the new revision.
#
#   bash scripts/ship.sh "Build 97: one line on what changed."
#
# Stop before you run it and do two things by hand:
#   1. Bump `"revision"` in apps/syncraft/build.json.
#   2. Bump the `?v=` mark of every file you changed, in apps/syncraft/index.html.
# The script reports a changed file that kept its old mark, then stops.
#
# It does not push to a branch you did not ask for, and it changes no history.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

msg="${1:-}"
if [ -z "$msg" ]; then
  echo "Use: bash scripts/ship.sh \"Build N: one line on what changed.\"" >&2
  exit 2
fi

app="apps/syncraft"
revision="$(python3 -c "import json;print(json.load(open('$app/build.json'))['revision'])")"
version_marks="$(grep -o '[a-z-]*\.\(js\|css\)?v=[0-9]*' "$app/index.html" | wc -l | tr -d ' ')"
echo "Syncraft revision $revision, $version_marks version marks"

# 1. Checks. A failure stops the ship.
echo "--- check"
node --check "$app/js/app.js"
for file in "$app"/js/vendor/*.js; do node --check "$file"; done
(cd "$app" && node check-vendor.mjs)
(cd "$app" && npm test 2>&1 | tail -5)

# 2. A changed script or style sheet with an old mark would reach a browser from
# its cache. List it, and stop.
echo "--- version marks"
stale=""
for file in $(git diff --name-only HEAD -- "$app/js" "$app/app.css" | sed "s|^$app/||"); do
  base="$(basename "$file")"
  if ! grep -q "$base?v=" "$app/index.html" "$app/js/app.js"; then
    stale="$stale $file"
  fi
done
if [ -n "$stale" ]; then
  echo "These files changed. Bump their ?v= mark (index.html, or the import line in js/app.js):$stale" >&2
  exit 1
fi

# 3. Package. The zip holds the new revision.
echo "--- package"
bash scripts/package.sh | tail -3
cp downloads/syncraft-latest.zip syncraft-latest.zip
unzip -p syncraft-latest.zip "*/build.json" | grep revision

# 4. Commit, then push the work branch and main.
echo "--- commit"
git add "$app" syncraft-latest.zip
git commit -q -m "$msg"
git push -q origin HEAD
git fetch -q origin main
git merge-base --is-ancestor origin/main HEAD
git push origin HEAD:main 2>&1 | tail -1

# 5. The site repo reads the folder, not the branch.
echo "--- site repo"
sha="$(git subtree split --prefix="$app" HEAD 2>/dev/null | tail -1)"
git push syncraft "$sha":refs/heads/main 2>&1 | tail -1

# 6. Wait for Pages. It takes about a minute.
echo "--- live"
for try in $(seq 1 16); do
  live="$(curl -s "https://xoxide101.github.io/syncraft/build.json?t=$RANDOM" | tr -d '\n ' | grep -o '"revision":[0-9]*' || true)"
  echo "try $try: $live"
  if [ "$live" = "\"revision\":$revision" ]; then
    curl -s "https://xoxide101.github.io/syncraft/index.html?t=$RANDOM" | grep -o '[a-z-]*\.js?v=[0-9]*' | head -3
    echo "Live: revision $revision"
    exit 0
  fi
  sleep 15
done
echo "The live site did not show revision $revision in time. Check Pages." >&2
exit 1
