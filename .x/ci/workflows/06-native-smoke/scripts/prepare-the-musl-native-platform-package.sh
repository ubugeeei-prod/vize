#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/06-native-smoke/scripts/prepare-the-musl-native-platform-package.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/support/github/stage-built-native-packages.ts ffi/node
test -f "ffi/node/npm/$NATIVE_PLATFORM/vize-vitrine.$NATIVE_PLATFORM.node"
