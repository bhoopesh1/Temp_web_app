#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

echo "========================================================"
echo "  Cadence Standalone Desktop Backend & Web App"
echo "  Local JSON Database: ./cadence-data/cadence-db.json"
echo "========================================================"

if [ ! -d "node_modules" ]; then
  echo "Installing dependencies..."
  npm install
fi

if [ ! -f "dist/index.html" ]; then
  echo "Building desktop frontend..."
  npm run build
fi

export NODE_ENV=production
echo "Starting Cadence Desktop Server on http://localhost:3000 (LAN port 8765)..."
node server.ts
