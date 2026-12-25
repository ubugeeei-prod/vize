#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-lsp-resources/scripts/install-the-repository-rust-toolchain.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
rustup toolchain install || rustup show active-toolchain
cargo --version
