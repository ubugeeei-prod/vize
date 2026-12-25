#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release/smoke-vizejs-wasm.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/commands/release/npm/smoke-wasm-package.ts ffi/wasm
node .x/commands/release/npm/smoke-release-install.ts ffi/wasm
