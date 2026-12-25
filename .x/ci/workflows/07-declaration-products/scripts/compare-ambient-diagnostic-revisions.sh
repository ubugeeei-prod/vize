#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/07-declaration-products/scripts/compare-ambient-diagnostic-revisions.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
[[ "$BASE_SHA" =~ ^[0-9a-f]{40}$ && "$HEAD_SHA" =~ ^[0-9a-f]{40}$ ]]
git fetch --no-tags --depth=1 origin "$BASE_SHA"
work="$RUNNER_TEMP/ambient-read-checkout"
head_suite=language_tools/server/src/ide/diagnostics/corsa/ambient_project
export CARGO_TARGET_DIR="$GITHUB_WORKSPACE/target"
base_package=
for side in base head; do
  revision="$BASE_SHA"
  if [[ "$side" == head ]]; then
    git worktree remove --force "$work"
    revision="$HEAD_SHA"
  fi
  git worktree add --quiet --detach "$work" "$revision"
  suite="$head_suite" package=vize_language_server
  # Commits from before the role folders call the same crate vize_maestro.
  if [[ -d "$work/crates/vize_maestro" ]]; then
    suite="crates/vize_maestro/${head_suite#language_tools/server/}" package=vize_maestro
  fi
  # The base executable finds the workspace as `../..` of its manifest folder,
  # and the head checkout replaces that tree: keep the folder so it resolves.
  if [[ "$side" == head && "$base_package" == vize_maestro ]]; then
    mkdir -p "$work/crates/vize_maestro"
  fi
  base_package="$package"
  for dir in node_modules playground/node_modules; do
    if [[ -d "$GITHUB_WORKSPACE/$dir" ]]; then ln -s "$GITHUB_WORKSPACE/$dir" "$work/$dir"; fi
  done
  # Instrument only the test module on the parent. Both executables
  # embed the same manifest path and run with the same pinned SDK.
  if [[ "$side" == base ]]; then
    cp "$GITHUB_WORKSPACE/$head_suite/tests/cost.rs" "$work/$suite/tests/cost.rs"
    if ! grep -Fxq 'mod cost;' "$work/$suite/tests.rs"; then
      echo 'mod cost;' >> "$work/$suite/tests.rs"
    fi
  fi
  cmp "$GITHUB_WORKSPACE/$head_suite/tests/cost.rs" "$work/$suite/tests/cost.rs"
  (cd "$work" && cargo test --locked --profile ci-opt -p "$package" --lib --features experimental-ambient-project,micro-profiling --no-run --message-format=json) > "$RUNNER_TEMP/ambient-$side.jsonl"
  mapfile -t exe < <(jq -r -f "$VIZE_CI_FILES/native-maestro-test-executable.jq" "$RUNNER_TEMP/ambient-$side.jsonl")
  [[ "${#exe[@]}" == 1 ]]
  cp "${exe[0]}" "$RUNNER_TEMP/ambient-$side"
done
phase_test=ide::diagnostics::corsa::ambient_project::tests::repeated::alternating_hosts_and_raw_reads_keep_the_current_native_answer
"$RUNNER_TEMP/ambient-head" --list | grep -Fx "$phase_test: test"
"$RUNNER_TEMP/ambient-head" --exact --ignored "$phase_test"
node .x/benchmarks/scripts/compare-ambient-diagnostics.ts "$RUNNER_TEMP/ambient-base" "$RUNNER_TEMP/ambient-head" "$RUNNER_TEMP/ambient-diagnostics.json" | tee -a "$GITHUB_STEP_SUMMARY"
