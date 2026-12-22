#!/usr/bin/env bash
# Build the web version into dist/: Rust core -> wasm, JS bundled with esbuild.
set -euo pipefail
cd "$(dirname "$0")"

cargo build --release --target wasm32-unknown-unknown -p gastronomio
rm -rf dist && mkdir -p dist/fonts
WASM=target/wasm32-unknown-unknown/release/gastronomio.wasm
# wasm-opt is optional: some distro builds reject newer wasm features.
if ! { command -v wasm-opt >/dev/null && wasm-opt -Oz --all-features --strip-debug "$WASM" -o dist/gastronomio.wasm; }; then
  cp "$WASM" dist/gastronomio.wasm
fi

(cd web && { [ -d node_modules ] || npm ci; } && npx esbuild src/main.js --bundle --minify --format=esm \
  --target=es2022 --outfile=../dist/main.js --legal-comments=none)
cp web/index.html web/style.css dist/
cp -r web/voices dist/
for w in 400 600; do cp web/node_modules/@fontsource/fredoka/files/fredoka-latin-$w-normal.woff2 dist/fonts/; done
cp web/node_modules/@fontsource/fredoka/LICENSE dist/fonts/OFL.txt 2>/dev/null || true
# Cache-bust: browsers (and GitHub Pages' 10 min cache) must fetch new builds.
H=$(cat dist/main.js dist/gastronomio.wasm dist/style.css | sha1sum | cut -c1-10)
sed -i "s/gastronomio\.wasm/gastronomio.wasm?v=$H/g; s/__BUILD__/$H/" dist/main.js dist/index.html
sed -i "s/\"main\.js\"/\"main.js?v=$H\"/; s/\"style\.css\"/\"style.css?v=$H\"/" dist/index.html
touch dist/.nojekyll
ls -la dist
