#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-ci-walltime/scripts/build-the-same-native-packages-and-docs-once.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/support/github/run-many.ts vp run --filter './ffi/node' build:ci -- vp run --filter './cli/npm/vize' build -- vp run --filter './builders/vite' build
vp run --no-cache --filter './docs' build
