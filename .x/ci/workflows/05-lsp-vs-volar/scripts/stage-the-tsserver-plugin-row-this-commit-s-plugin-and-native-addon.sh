#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/05-lsp-vs-volar/scripts/stage-the-tsserver-plugin-row-this-commit-s-plugin-and-native-addon.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
# Same profile as the vize rows; published addons use `release`.
cargo build --profile ci-opt -p vize_ffi --features napi,legacy
root="$RUNNER_TEMP/tsserver-plugin/node_modules"
mkdir -p "$root/@vizejs"
cp -R ffi/node "$root/@vizejs/native"
cp target/ci-opt/libvize_ffi.so "$root/@vizejs/native/vize-vitrine.linux-x64-gnu.node"
cp -R typechecker/adapters/typescript-plugin "$root/@vizejs/typescript-vue-plugin"
rm -rf "$root/@vizejs/native/node_modules" "$root/@vizejs/typescript-vue-plugin/node_modules"
# The project's TypeScript: the same tsserver the Volar row runs.
ln -s "$RUNNER_TEMP/tools/node_modules/typescript" "$root/typescript"

if [ -n "$COMPARE_REF" ]; then
  root="$RUNNER_TEMP/tsserver-plugin-compare/node_modules"
  mkdir -p "$root/@vizejs"
  native="$RUNNER_TEMP/compare/ffi/node"
  plugin="$RUNNER_TEMP/compare/typechecker/adapters/typescript-plugin"
  # Commits from before the role folders keep every package under npm.
  if [ -d "$RUNNER_TEMP/compare/npm/typescript-plugin" ]; then
    native="$RUNNER_TEMP/compare/npm/native"
    plugin="$RUNNER_TEMP/compare/npm/typescript-plugin"
  fi
  cp -R "$native" "$root/@vizejs/native"
  cp "$RUNNER_TEMP/vize-vitrine-compare.node" "$root/@vizejs/native/vize-vitrine.linux-x64-gnu.node"
  cp -R "$plugin" "$root/@vizejs/typescript-vue-plugin"
  rm -rf "$root/@vizejs/native/node_modules" "$root/@vizejs/typescript-vue-plugin/node_modules"
  ln -s "$RUNNER_TEMP/tools/node_modules/typescript" "$root/typescript"
fi
