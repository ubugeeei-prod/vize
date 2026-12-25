#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-vitest/scripts/module-cache-build-the-actual-source-addon-and-vite-adapter.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp run --workspace-root build:native:test
vp run --workspace-root build:vite-plugin
node builders/vite/scripts/run-tests.ts --require-prepared
