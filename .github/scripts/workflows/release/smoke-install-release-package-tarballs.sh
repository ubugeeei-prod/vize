#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/scripts/workflows/release/smoke-install-release-package-tarballs.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
read -ra js <<< "$RELEASE_JS_PACKAGES"
read -ra locales <<< "$RELEASE_LOCALE_PACKAGES"
node tools/commands/release/npm/smoke-release-install.ts --prepare-manifests --runtime-checks --bun-runtime-checks \
  --content-mapper-launch-checks \
  npm/native npm/native/npm/* npm/fresco-native "${js[@]}" "${locales[@]}"
