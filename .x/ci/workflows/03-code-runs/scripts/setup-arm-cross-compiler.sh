#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-code-runs/scripts/setup-arm-cross-compiler.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
sudo apt-get update
sudo apt-get install --yes --no-install-recommends gcc-aarch64-linux-gnu g++-aarch64-linux-gnu
aarch64-linux-gnu-gcc --version
