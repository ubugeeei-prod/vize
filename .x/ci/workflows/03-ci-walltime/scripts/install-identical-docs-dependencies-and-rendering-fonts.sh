#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-ci-walltime/scripts/install-identical-docs-dependencies-and-rendering-fonts.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/support/github/vp-install.ts --filter './docs...' --filter './builders/vite...' --filter './cli/npm/vize...' --filter './ffi/node...' --filter './ui/ui...' --filter './ui/compose/core...'
sudo apt-get update
sudo apt-get install -y --no-install-recommends fonts-noto-cjk
