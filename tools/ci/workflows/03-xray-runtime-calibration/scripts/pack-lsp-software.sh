#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-xray-runtime-calibration/scripts/pack-lsp-software.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
directory="${RUNNER_TEMP}/lsp-cpu-clock"
for file in "$directory"/*.data "$directory"/vize-symbols "$directory"/corsa-image; do
  if [ -f "$file" ]; then gzip -1 -k "$file"; fi
done
