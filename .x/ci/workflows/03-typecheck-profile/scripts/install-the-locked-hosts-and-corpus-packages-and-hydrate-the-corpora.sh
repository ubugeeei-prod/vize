#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/03-typecheck-profile/scripts/install-the-locked-hosts-and-corpus-packages-and-hydrate-the-corpora.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
npm ci --prefix .x/benchmarks/typecheck-hosts --ignore-scripts --no-audit --no-fund
npm ci --prefix .x/benchmarks/typecheck-corpora --ignore-scripts --no-audit --no-fund
read -ra submodules <<< "$(node .x/benchmarks/scripts/typecheck-profile.ts --print-submodules --corpora "$CORPORA")"
fixtures_csv="$(IFS=,; printf '%s' "${submodules[*]}")"
node .x/support/compat/fixtures/fixture-fetch.ts fetch --jobs 4 --fixtures "$fixtures_csv"
