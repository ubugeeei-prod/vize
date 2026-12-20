#!/bin/sh
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/scripts/workflows/v1-supported-matrix/observe-musl.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
apk add --no-cache git su-exec
export GITHUB_SHA="$SOURCE_SHA"
npm_config_cache="$(su-exec "$OWNER" mktemp -d)"
export npm_config_cache
su-exec "$OWNER" node npm/native/scripts/native-build-receipt.mjs
su-exec "$OWNER" npm ci --ignore-scripts --no-audit --no-fund --prefix "$COMPILER_FIXTURE/runtime"
su-exec "$OWNER" node tools/commands/release/v1-compiler-five-case.ts
