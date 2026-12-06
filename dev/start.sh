#!/usr/bin/env bash
# Start Moneycraft: check Node, create .env, install dependencies, run the
# database-free checks, then start the server.
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 18 or newer is required: https://nodejs.org"
  exit 1
fi

node -e 'if (Number(process.versions.node.split(".")[0]) < 18) { console.error(`Node 18+ required, found ${process.version}`); process.exit(1); }'

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example."
  echo "If your MySQL needs a password, edit DB_USER / DB_PASSWORD in .env first."
fi

if [ ! -d node_modules ]; then
  echo "Installing dependencies…"
  npm install
fi

echo
node scripts/check.mjs
echo
echo "Starting. Open http://localhost:3000"
echo "Self test: http://localhost:3000/selftest.html"
echo
exec npm start
