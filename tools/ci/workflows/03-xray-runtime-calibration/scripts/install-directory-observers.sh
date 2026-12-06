#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-xray-runtime-calibration/scripts/install-directory-observers.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
sudo apt-get update -qq
sudo apt-get install -y -qq --no-install-recommends strace linux-tools-generic valgrind
