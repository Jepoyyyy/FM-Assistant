#!/usr/bin/env bash
set -e

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
cd "$DIR"

if [ ! -d "out" ] || [ ! -f "out/index.html" ]; then
  echo "Building static export for desktop..."
  bun run build
fi

echo "Starting FM24 Tactical Builder Desktop..."
exec npx electron . "$@"
