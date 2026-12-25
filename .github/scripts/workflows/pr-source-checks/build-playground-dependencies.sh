#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/pr-source-checks/build-playground-dependencies.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp run --filter './ffi/node' build:ci && vp run --workspace-root build:packages
