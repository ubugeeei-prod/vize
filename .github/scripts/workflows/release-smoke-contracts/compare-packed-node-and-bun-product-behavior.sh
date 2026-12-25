#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release-smoke-contracts/compare-packed-node-and-bun-product-behavior.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/commands/release/npm/smoke-release-install.ts \
  --prepare-manifests \
  --runtime-checks \
  --bun-runtime-checks ffi/node ffi/node/npm/* cli/npm/vize builders/vite builders/unplugin linter/adapters/oxlint
