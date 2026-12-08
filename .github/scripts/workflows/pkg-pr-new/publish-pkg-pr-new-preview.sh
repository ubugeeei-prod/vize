#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/scripts/workflows/pkg-pr-new/publish-pkg-pr-new-preview.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -e
OUTPUT_FILE=$(mktemp)
if vp exec pkg-pr-new publish --pnpm --packageManager=pnpm --comment=update \
  './npm/cli' \
  './npm/create-fresco' \
  './npm/builder/vite' \
  './npm/linter/oxlint' \
  './npm/builder/unplugin' \
  './npm/fresco' \
  './npm/mcp-musea' \
  './npm/builder/vite-musea' \
  './npm/builder/rspack' \
  './npm/framework/musea-nuxt' \
  './npm/framework/nuxt-lint-config' \
  './npm/framework/nuxt' \
  './npm/ui' \
  './npm/locale/ja' \
  './npm/locale/zh' 2>&1 | tee "$OUTPUT_FILE"; then
  exit 0
fi
if grep -q "The app https://github.com/apps/pkg-pr-new is not installed" "$OUTPUT_FILE"; then
  echo "::warning::pkg-pr-new GitHub App is not installed on this repository. Install https://github.com/apps/pkg-pr-new to enable preview publishing. Skipping for now."
  exit 0
fi
exit 1
