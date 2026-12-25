#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release/smoke-install-release-package-tarballs.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
read -ra js <<< "$RELEASE_JS_PACKAGES"
read -ra locales <<< "$RELEASE_LOCALE_PACKAGES"
node .x/commands/release/npm/smoke-release-install.ts --prepare-manifests --runtime-checks --bun-runtime-checks \
  --content-mapper-launch-checks \
  ffi/node ffi/node/npm/* tui/native "${js[@]}" "${locales[@]}"
