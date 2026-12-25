#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/04-typechecker-native-phases/scripts/qualify-optional-callable-defaults-in-the-source-cli-and-editor.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
unset VIZE_TEST_DISABLE_TSGO
cd "$NATIVE_PHASE_SOURCE_ROOT"
cargo test --locked --profile ci-opt -p vize --test integration \
  --config 'profile.ci-opt.inherits="release"' \
  --config 'profile.ci-opt.lto="thin"' \
  --config 'profile.ci-opt.codegen-units=16' \
  --config 'profile.ci-opt.package.vize.strip="symbols"' -- check_undefined_default_props_cli:: --nocapture
export VIZE_TEST_TSGO_PATH="$(node "$VIZE_CI_FILES/qualify-optional-callable-defaults-in-the-source-cli-and-editor.ts")"
export CORSA_PATH="$VIZE_TEST_TSGO_PATH"
node "$VIZE_CI_FILES/qualify-optional-callable-defaults-in-the-source-cli-and-editor-2.ts"
cp typechecker/typechecker/src/batch/type_checker/tests/recent_issues/imported_runtime_props.rs "$VIZE_DEFAULT_PROP_CAPTURE/imported-runtime-props.fixture.rs"
set +e
cargo test --locked --profile ci-opt -p vize_typechecker --lib \
  batch::type_checker::tests::recent_issues::imported_runtime_props \
  --config 'profile.ci-opt.inherits="release"' \
  --config 'profile.ci-opt.lto="thin"' \
  --config 'profile.ci-opt.codegen-units=16' -- --nocapture \
  > "$VIZE_DEFAULT_PROP_CAPTURE/imported-runtime-props.stdout.txt" \
  2> "$VIZE_DEFAULT_PROP_CAPTURE/imported-runtime-props.stderr.txt"
runtime_status=$?
set -e
printf '%s\n' "$runtime_status" > "$VIZE_DEFAULT_PROP_CAPTURE/imported-runtime-props.status.txt"
cat "$VIZE_DEFAULT_PROP_CAPTURE/imported-runtime-props.stdout.txt" "$VIZE_DEFAULT_PROP_CAPTURE/imported-runtime-props.stderr.txt"
test "$runtime_status" -eq 0
cargo test --locked --profile ci-opt -p vize_language_server --lib editor_typecheck_defaults_tests \
  --config 'profile.ci-opt.inherits="release"' \
  --config 'profile.ci-opt.lto="thin"' \
  --config 'profile.ci-opt.codegen-units=16' -- --nocapture
node "$VIZE_CI_FILES/qualify-optional-callable-defaults-in-the-source-cli-and-editor-3.ts"
