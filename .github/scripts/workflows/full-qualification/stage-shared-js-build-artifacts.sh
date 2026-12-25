#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/full-qualification/stage-shared-js-build-artifacts.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
mkdir -p .artifacts/shared-js-build/ffi/node
mkdir -p .artifacts/shared-js-build/cli/npm/vize
mkdir -p .artifacts/shared-js-build/builders/vite
cp ffi/node/*.node .artifacts/shared-js-build/ffi/node/
cp ffi/node/index.js ffi/node/index.d.ts .artifacts/shared-js-build/ffi/node/
cp -R cli/npm/vize/dist .artifacts/shared-js-build/cli/npm/vize/
cp -R builders/vite/dist .artifacts/shared-js-build/builders/vite/
