#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-level-memory/scripts/install-exact-measurement-rust-and-callgrind-identity-provider.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
rustup toolchain install 1.100.0 --profile minimal
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends valgrind
