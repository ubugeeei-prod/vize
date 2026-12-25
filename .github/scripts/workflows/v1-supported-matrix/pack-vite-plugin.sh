#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/v1-supported-matrix/pack-vite-plugin.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp run --filter './builders/unplugin' build
vp run --filter './builders/vite' build
