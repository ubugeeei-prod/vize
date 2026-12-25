#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/05-lsp-vs-volar/scripts/build-this-commit.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
cargo build --profile ci-opt -p vize
# `vize lsp` starts the `vize-lsp` beside it, so both stay in one directory.
mkdir -p "$RUNNER_TEMP/vize-head"
cp target/ci-opt/vize target/ci-opt/vize-lsp "$RUNNER_TEMP/vize-head/"
