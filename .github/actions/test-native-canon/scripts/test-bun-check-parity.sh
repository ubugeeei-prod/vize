#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/test-native-canon/scripts/test-bun-check-parity.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
(cd tests/bun-host && npm ci --ignore-scripts --no-audit --no-fund)
cargo build --locked --profile ci -p vize --bin vize-content-mapper
VIZE_BUN_HOST_BINARIES="$PWD/target/ci" node --test tests/bun-host/check-parity.test.ts
