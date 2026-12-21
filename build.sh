#!/usr/bin/env bash
# Build the web version into dist/: Rust core -> wasm, JS bundled with esbuild.
set -euo pipefail
cd "$(dirname "$0")"

cargo build --release --target wasm32-unknown-unknown -p gastronomio
rm -rf dist && mkdir -p dist/fonts
WASM=target/wasm32-unknown-unknown/release/gastronomio.wasm
if command -v wasm-opt >/dev/null; then
  wasm-opt -Oz --strip-debug "$WASM" -o dist/gastronomio.wasm
else
  cp "$WASM" dist/gastronomio.wasm
fi

(cd web && { [ -d node_modules ] || npm ci; } && npx esbuild src/main.js --bundle --minify --format=esm \
  --target=es2022 --outfile=../dist/main.js --legal-comments=none)
cp web/index.html web/style.css dist/
for w in 400 600; do cp web/node_modules/@fontsource/fredoka/files/fredoka-latin-$w-normal.woff2 dist/fonts/; done
cp web/node_modules/@fontsource/fredoka/LICENSE dist/fonts/OFL.txt 2>/dev/null || true
touch dist/.nojekyll
ls -la dist
