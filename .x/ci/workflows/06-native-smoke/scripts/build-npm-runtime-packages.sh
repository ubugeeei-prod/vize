#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/06-native-smoke/scripts/build-npm-runtime-packages.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp run --filter './cli/npm/vize' build
vp run --filter './builders/vite' build
