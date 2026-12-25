#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/10-musea-browser/scripts/build-the-exact-source-native-binding-and-gallery.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp run --filter './ffi/node' build:ci
vp run --filter './cli/npm/vize' build
vp run --filter './builders/vite' build
vp run --filter './gallery/adapters/vite-plugin' build
