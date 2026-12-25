#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-typecheck-compare/scripts/corpus-build-the-native-binding-and-the-vize-package-for-base-and-head.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
roles=(base head)
# An A/A run builds its one SHA once; pair-base links to pair-head.
if [[ "$BASE_SHA" == "$HEAD_SHA" ]]; then roles=(head); fi
for role in "${roles[@]}"; do
  (
    cd "$RUNNER_TEMP/pair-$role"
    cli=./cli/npm/vize native=./ffi/node
    # Commits from before the role folders keep both packages under npm.
    if [[ ! -d "$cli" ]]; then
      cli=./npm/cli native=./npm/native
      mkdir -p cli/npm ffi
      ln -s ../../npm/cli cli/npm/vize
      ln -s ../npm/native ffi/node
    fi
    vp install --frozen-lockfile --prefer-offline --filter "$cli..." --filter "$native..."
    # Install each rust-toolchain.toml toolchain before the parallel builds race on it.
    cargo --version
  )
done
pids=()
for role in "${roles[@]}"; do
  (
    cd "$RUNNER_TEMP/pair-$role"
    if [[ "$OWNED_PAIR" == true ]]; then export CARGO_TARGET_DIR="$PWD/target"; fi
    vp run --workspace-root build:native > "$RUNNER_TEMP/build-$role.log" 2>&1
  ) &
  pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=1; done
for role in "${roles[@]}"; do echo "::group::native build $role"; tail -n 40 "$RUNNER_TEMP/build-$role.log"; echo "::endgroup::"; done
[[ "$status" == 0 ]]
for role in "${roles[@]}"; do
  (
    cd "$RUNNER_TEMP/pair-$role"
    cli=./cli/npm/vize
    if [[ -L "$cli" ]]; then cli=./npm/cli; fi
    vp run --filter "$cli" build
  )
  git -C "$RUNNER_TEMP/pair-$role" rev-parse HEAD
done
