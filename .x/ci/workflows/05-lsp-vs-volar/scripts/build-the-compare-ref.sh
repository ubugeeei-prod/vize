#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/05-lsp-vs-volar/scripts/build-the-compare-ref.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
git fetch --no-tags --depth 1 "https://github.com/${GITHUB_REPOSITORY}.git" "$COMPARE_REF"
git worktree add "$RUNNER_TEMP/compare" FETCH_HEAD
(cd "$RUNNER_TEMP/compare" && CARGO_TARGET_DIR="$GITHUB_WORKSPACE/target" cargo build --profile ci-opt -p vize)
# Releases before the `vize-lsp` split run the server inside `vize`.
mkdir -p "$RUNNER_TEMP/vize-compare"
cp target/ci-opt/vize "$RUNNER_TEMP/vize-compare/"
if [ -f target/ci-opt/vize-lsp ]; then cp target/ci-opt/vize-lsp "$RUNNER_TEMP/vize-compare/"; fi
# Commits from before the role folders call the same crate vize_vitrine.
package=vize_ffi
if [ -d "$RUNNER_TEMP/compare/crates/vize_vitrine" ]; then package=vize_vitrine; fi
(cd "$RUNNER_TEMP/compare" && CARGO_TARGET_DIR="$GITHUB_WORKSPACE/target" cargo build --profile ci-opt -p "$package" --features napi,legacy)
cp "target/ci-opt/lib$package.so" "$RUNNER_TEMP/vize-vitrine-compare.node"
