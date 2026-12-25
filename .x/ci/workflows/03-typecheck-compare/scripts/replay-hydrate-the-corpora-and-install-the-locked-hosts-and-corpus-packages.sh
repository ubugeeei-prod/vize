#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-typecheck-compare/scripts/replay-hydrate-the-corpora-and-install-the-locked-hosts-and-corpus-packages.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
chmod +x replay-bin/*/*/vize
node .x/support/compat/fixtures/fixture-fetch.ts fetch --jobs 4 --fixtures "$CORPORA"
npm ci --prefix .x/benchmarks/typecheck-hosts --ignore-scripts --no-audit --no-fund
npm ci --prefix .x/benchmarks/typecheck-corpora --ignore-scripts --no-audit --no-fund
packages=(time)
[[ "$PROFILE" == true ]] && packages+=(strace linux-tools-generic)
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends "${packages[@]}" > /dev/null
