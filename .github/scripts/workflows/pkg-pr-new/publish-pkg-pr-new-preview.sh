#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/pkg-pr-new/publish-pkg-pr-new-preview.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -e
OUTPUT_FILE=$(mktemp)
if vp exec pkg-pr-new publish --pnpm --packageManager=pnpm --comment=update \
  './cli/npm/vize' \
  './tui/create' \
  './builders/vite' \
  './linter/adapters/oxlint' \
  './builders/unplugin' \
  './tui/fresco' \
  './gallery/mcp' \
  './gallery/adapters/vite-plugin' \
  './builders/rspack' \
  './gallery/adapters/nuxt' \
  './linter/adapters/nuxt-lint-config' \
  './builders/nuxt' \
  './ui/core' \
  './shared/i18n/locale-ja' \
  './shared/i18n/locale-zh' 2>&1 | tee "$OUTPUT_FILE"; then
  exit 0
fi
if grep -q "The app https://github.com/apps/pkg-pr-new is not installed" "$OUTPUT_FILE"; then
  echo "::warning::pkg-pr-new GitHub App is not installed on this repository. Install https://github.com/apps/pkg-pr-new to enable preview publishing. Skipping for now."
  exit 0
fi
exit 1
