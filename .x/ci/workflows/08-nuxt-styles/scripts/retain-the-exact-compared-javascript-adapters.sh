#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-nuxt-styles/scripts/retain-the-exact-compared-javascript-adapters.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
adapters="$RUNNER_TEMP/$PROOF/compared-adapters"
mkdir -p "$adapters/candidate" "$adapters/published"
for adapter in vite-plugin nuxt; do
  published="$FIXTURE/node_modules/@vizejs/$adapter/dist"
  if [[ -d "$published" ]]; then cp -R "$published" "$adapters/published/$adapter"; fi
done
if [[ -d builders/vite/dist ]]; then cp -R builders/vite/dist "$adapters/candidate/vite-plugin"; fi
if [[ -d builders/nuxt/dist ]]; then cp -R builders/nuxt/dist "$adapters/candidate/nuxt"; fi
