#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/check-reference-path/run.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set +e
cargo test --locked --profile ci-opt -p vize --test integration -- check_reference_path_cli::
cli_exit=$?
cargo test --locked --profile ci-opt -p vize_typechecker --lib reference_paths::
native_exit=$?
cargo test --locked --profile ci-opt -p vize_typechecker_generator --lib reference_paths::
generator_exit=$?
cargo test --locked --profile ci-opt -p vize_typechecker_session --lib reference_paths::
session_exit=$?
cargo test --locked --profile ci-opt -p vize_typechecker --lib css_side_effect_import::
assets_exit=$?
[[ "$cli_exit" == 0 && "$native_exit" == 0 && "$generator_exit" == 0 && "$session_exit" == 0 && "$assets_exit" == 0 ]] && VIZE_NESTED_BATCH_CAPTURE_DIR="$RUNNER_TEMP/outside-import-types/nested-batch-config" bash .github/actions/check-batch-generated-config/run.sh &&
  bash .github/actions/check-computed-inlay/run.sh && \
  bash .github/actions/check-editor-jsconfig/run.sh && \
  bash .github/actions/check-package-private-imports/run.sh && \
  bash .github/actions/check-component-tag-types/run.sh && \
  bash .github/actions/check-project-navigation/run.sh
