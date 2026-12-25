#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/level-instruction-counts/install-measurement-tools.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
rustup toolchain install 1.100.0 --profile minimal
sudo apt-get update -qq && sudo apt-get install -y --no-install-recommends valgrind
