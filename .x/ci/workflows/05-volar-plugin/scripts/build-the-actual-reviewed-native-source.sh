#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/05-volar-plugin/scripts/build-the-actual-reviewed-native-source.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
test "$(git rev-parse HEAD)" = "$VIZE_SOURCE_SHA"
token="$(openssl rand -hex 16)"
VIZE_NATIVE_BUILD_TOKEN="$token" cargo build --profile ci -p vize_ffi --features napi
cp target/ci/libvize_ffi.so ffi/node/vize-vitrine.linux-x64-gnu.node
echo "VIZE_VOLAR_EXPECTED_NATIVE_TOKEN=$token" >> "$GITHUB_ENV"
echo "NAPI_RS_NATIVE_LIBRARY_PATH=$GITHUB_WORKSPACE/ffi/node/vize-vitrine.linux-x64-gnu.node" >> "$GITHUB_ENV"
