#!/usr/bin/env bash
# Run after PWMAX_DEPLOY_TARGET=vps npm run build.
# Package the actual Next.js standalone server and its static assets.
set -Eeuo pipefail
OUT="$1"
test -n "$OUT"
test -f .next/standalone/server.js
test -d .next/static
mkdir -p .next/standalone/.next
rm -rf .next/standalone/.next/static
cp -a .next/static .next/standalone/.next/static
if test -d public; then cp -a public .next/standalone/public; fi
tar -C .next/standalone -czf "$OUT" .
# Consume the full listing: grep -q exits early and makes tar SIGPIPE with pipefail.
tar -tzf "$OUT" | awk '$0=="./server.js" || $0=="server.js" { found=1 } END { exit !found }'
echo "Packed standalone Next.js for VPS: $OUT"
