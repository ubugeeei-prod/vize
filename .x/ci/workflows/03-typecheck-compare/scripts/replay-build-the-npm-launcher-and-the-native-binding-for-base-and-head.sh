#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-typecheck-compare/scripts/replay-build-the-npm-launcher-and-the-native-binding-for-base-and-head.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
# Commits from before the role folders keep both packages under npm. A link at
# the present place lets every later step name them alike.
packages() {
  cli=./cli/npm/vize native=./ffi/node
  if [[ ! -d "$cli" || -L "$cli" ]]; then cli=./npm/cli native=./npm/native; fi
}
for side in base head; do
  sha=$BASE; [[ $side == head ]] && sha=$HEAD
  git fetch --no-tags --depth=1 "https://github.com/$GITHUB_REPOSITORY.git" "$sha"
  git worktree add --detach "$RUNNER_TEMP/npm-$side" "$sha"
  (
    cd "$RUNNER_TEMP/npm-$side"
    packages
    if [[ "$cli" == ./npm/cli ]]; then
      mkdir -p cli/npm
      ln -s ../../npm/cli cli/npm/vize
    fi
    vp install --frozen-lockfile --prefer-offline --filter "$cli..." --filter "$native..." > /dev/null
    cargo --version
  )
done
pids=()
for side in base head; do
  (cd "$RUNNER_TEMP/npm-$side" && vp run --workspace-root build:native > "$RUNNER_TEMP/native-$side.log" 2>&1) &
  pids+=("$!")
done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=1; done
for side in base head; do tail -n 5 "$RUNNER_TEMP/native-$side.log"; done
[[ "$status" == 0 ]]
for side in base head; do (cd "$RUNNER_TEMP/npm-$side" && packages && vp run --filter "$cli" build > /dev/null); done
