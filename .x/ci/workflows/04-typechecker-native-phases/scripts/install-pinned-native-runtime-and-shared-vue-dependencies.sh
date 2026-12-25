#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/04-typechecker-native-phases/scripts/install-pinned-native-runtime-and-shared-vue-dependencies.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail; vp install --frozen-lockfile --prefer-offline; bash tools/support/compat/github/native-syntax-semantics.sh
if [[ "$GITHUB_EVENT_NAME" == workflow_dispatch ]]; then
  for dependency_root in node_modules tests/node_modules playground/node_modules npm/cli/node_modules crates/vize_patina/tests/fixtures/unsafe-template-binding/reports-8752-8755/node_modules; do
    [[ ! -e "$NATIVE_PHASE_SOURCE_ROOT/$dependency_root" ]]
    ln -s "$GITHUB_WORKSPACE/$dependency_root" "$NATIVE_PHASE_SOURCE_ROOT/$dependency_root"
  done
  for package_json in node_modules/oxfmt/package.json tests/node_modules/vue/package.json tests/node_modules/vue-component-type-helpers/package.json tests/node_modules/vue-ssr-css-vars-oracle/package.json playground/node_modules/vue/package.json npm/cli/node_modules/vue/package.json crates/vize_patina/tests/fixtures/unsafe-template-binding/reports-8752-8755/node_modules/vue/package.json crates/vize_patina/tests/fixtures/unsafe-template-binding/reports-8752-8755/node_modules/vue-router/package.json; do
    test -f "$NATIVE_PHASE_SOURCE_ROOT/$package_json"
  done
fi
bash tools/support/compat/github/native-syntax-semantics.sh; bash tools/support/compat/github/native-javascript-sfc-membership.sh
CORSA_PATH="$GITHUB_WORKSPACE/tests/node_modules/historical-checker-linux-x64/lib/tsc" bash tools/support/compat/github/native-empty-vue-star-exports.sh
