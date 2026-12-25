#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release/publish-native-platforms-before-dependent-packages.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
read -ra js <<< "$RELEASE_JS_PACKAGES"
read -ra locales <<< "$RELEASE_LOCALE_PACKAGES"
platforms=(ffi/node/npm)
native=(ffi/node)
dependents=(tui/native ffi/wasm "${js[@]}" "${locales[@]}")
node .x/support/release/publish_npm_package_dirs/main.ts "${platforms[@]}" --concurrency 8 --provenance
node .x/support/release/publish_npm_package_dirs/main.ts "${native[@]}" --concurrency 1 --provenance
node .x/support/release/publish_npm_package_dirs/main.ts "${dependents[@]}" --concurrency 16 --provenance --no-wait
echo "packages=$(node .x/support/release/publish_npm_package_dirs/main.ts --names "${platforms[@]}" "${native[@]}" "${dependents[@]}")" >> "$GITHUB_OUTPUT"
