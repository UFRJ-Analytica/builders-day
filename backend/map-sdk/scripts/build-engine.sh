#!/usr/bin/env bash
# Compila o motor gpui-maps para wasm e monta a pasta `engine/`, que o
# servidor publica em `/engine/`. A pasta `engine/` É COMMITADA: o deploy
# (Railway) não precisa do checkout do gpui-maps nem do toolchain wasm.
#
#   GPUI_MAPS=/caminho/para/gpui-maps ./scripts/build-engine.sh
#
# Precisa de: `rustup target add wasm32-unknown-unknown` e
# `cargo install wasm-bindgen-cli --version 0.2.127 --locked`
# (a versão que `gpui-maps/web/Cargo.toml` fixa).
#
# Não precisa do Xcode/`metal`: o build web usa WebGPU/WebGL2 no navegador.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"

GPUI_MAPS="${GPUI_MAPS:-$HOME/Documents/kognilabs/gpui-maps}"
WEB="$GPUI_MAPS/web"
[ -f "$WEB/Cargo.toml" ] || { echo "gpui-maps não encontrado em $GPUI_MAPS (defina GPUI_MAPS)" >&2; exit 1; }

# Sem token do Mapbox: só os estilos abertos (OpenFreeMap), sem chave.
unset MAPBOX_ACCESS_TOKEN GPUI_MAP_ALLOW_MAPBOX
if [ "${SKIP_CARGO:-}" != "1" ]; then
  (cd "$WEB" && cargo build --release --target wasm32-unknown-unknown)
fi
TARGET_DIR="$(cd "$WEB" && cargo metadata --format-version 1 --no-deps \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["target_directory"])')"
WASM="$TARGET_DIR/wasm32-unknown-unknown/release/gpui_maps_web.wasm"
[ -s "$WASM" ] || { echo "BUILD FALHOU: $WASM não existe" >&2; exit 1; }

OUT=engine
mkdir -p "$OUT/routes"
wasm-bindgen --target web --no-typescript --out-dir "$OUT" "$WASM"

# A página do motor: a do gpui-maps, intacta (ela carrega os ids que o Rust
# procura e o contêiner de atribuição), mais a nossa ponte e o nosso CSS.
python3 - "$WEB/index.html" "$OUT/index.html" <<'PY'
import sys
src, dst = sys.argv[1], sys.argv[2]
html = open(src, encoding="utf-8").read()
assert 'id="credit-lines"' in html, "a página perdeu o contêiner de atribuição"
html = html.replace("<title>gpui-maps, in a browser</title>", "<title>Mapa · Monitor da Mobilidade</title>")
html += '\n<link rel="stylesheet" href="./rio-shell.css">\n<script type="module" src="./rio-bridge.js"></script>\n'
open(dst, "w", encoding="utf-8").write(html)
PY
cp "$WEB/sweep.js" "$WEB/census.js" "$OUT/"
cp shell/rio-shell.css shell/rio-bridge.js "$OUT/"

# Estilos abertos (seis mapas-base sem chave).
cp "$GPUI_MAPS"/examples/styles-open/open-*-style.json "$GPUI_MAPS/examples/liberty-style.json" \
   "$GPUI_MAPS/demos/positron-style.json" "$OUT/"
# Rotas de exemplo da navegação curva a curva.
cp "$GPUI_MAPS"/tests/fixtures/routes/*.json "$OUT/routes/"
# Fontes dos rótulos (OFL: a licença viaja junto) e ícones (maki, CC0).
cp "$GPUI_MAPS"/assets/fonts/NotoSansJP-Regular.japan-subset.otf \
   "$GPUI_MAPS"/assets/fonts/NotoSansJP-Bold.japan-subset.otf \
   "$GPUI_MAPS"/assets/fonts/NotoSans-Regular.latin-subset.ttf \
   "$GPUI_MAPS"/assets/fonts/NotoSans-Bold.latin-subset.ttf \
   "$GPUI_MAPS"/assets/fonts/LICENSE-OFL.txt "$OUT/"
cp "$WEB/sprites/japan-sprite@2x.png" "$WEB/sprites/japan-sprite@2x.json" "$OUT/"
cp "$WEB/sprites/maki/LICENSE.txt" "$OUT/LICENSE-MAKI.txt"
cp "$GPUI_MAPS/LICENSE-MIT" "$GPUI_MAPS/LICENSE-APACHE" "$GPUI_MAPS/NOTICE" "$GPUI_MAPS/ATTRIBUTION.md" "$OUT/" 2>/dev/null || true

# O wasm já comprimido: o servidor entrega o .gz sem gastar CPU por pedido.
gzip -9 -k -f "$OUT/gpui_maps_web_bg.wasm"

{
  echo "gpui-maps web engine"
  echo "commit: $(git -C "$GPUI_MAPS" rev-parse --short HEAD 2>/dev/null || echo desconhecido)"
  echo "wasm sha256: $(shasum -a 256 "$OUT/gpui_maps_web_bg.wasm" | cut -d' ' -f1)"
} > "$OUT/VERSION"

echo "engine/: wasm $(du -h "$OUT/gpui_maps_web_bg.wasm" | cut -f1), total $(du -sh "$OUT" | cut -f1)"
