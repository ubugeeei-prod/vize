#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/07-proofs/scripts/produce-literal-bytes-from-the-compiler-writer.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo test --locked --profile ci-opt -p vize_shared_lib --lib js_string::tests
cargo test --locked --profile ci-opt -p vize_shared_lib --test emitted_string_literals
