#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 20 ou mais recente é necessário para a versão completa."
  echo "https://nodejs.org/"
  exit 1
fi

if [ ! -d node_modules ]; then
  npm install
fi

echo "Preparando sempre a versão mais recente..."
npm start
