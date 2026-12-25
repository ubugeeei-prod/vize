#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/09-prettier-plugin/scripts/build-exact-source-binding-and-package-exports.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
test "$(git rev-parse HEAD)" = "$SOURCE_SHA"
test "$(node "$VIZE_CI_FILES/build-exact-source-binding-and-package-exports.cjs")" = 24.14.0
vp run --workspace-root build:native:test
cd formatter/adapters/prettier
vp check src test vite.config.ts
vp pack
