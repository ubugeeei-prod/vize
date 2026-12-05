#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-xray-runtime-calibration/scripts/readset-pair.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
python3 "${VIZE_CI_FILES}/readset-pair.py"
