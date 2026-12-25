#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release-glibc-floor/build-packed-runtime-packages.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp run --filter './cli/npm/vize' build
vp run --filter './builders/unplugin' build
vp run --filter './builders/vite' build
