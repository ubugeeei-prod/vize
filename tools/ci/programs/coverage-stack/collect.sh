#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/tools/ci/programs/coverage-stack/collect.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
output="$RUNNER_TEMP/source-coverage-stack-diagnostics"
node tools/ci/commands/coverage-stack-diagnostics.ts snapshot "$output"
cargo llvm-cov show-env --export-prefix > "$output/coverage-env.sh"
(
  . "$output/coverage-env.sh"
  cargo nextest list --locked --workspace --binaries-only --message-format json > "$output/binaries.json" 2> "$output/list-build.log"
)
node tools/ci/commands/coverage-stack-diagnostics.ts collect "$output"
