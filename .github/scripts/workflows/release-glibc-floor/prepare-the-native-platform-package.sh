#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/release-glibc-floor/prepare-the-native-platform-package.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/support/github/stage-built-native-packages.ts ffi/node
test -f "ffi/node/npm/$NATIVE_PLATFORM/vize-vitrine.$NATIVE_PLATFORM.node"
