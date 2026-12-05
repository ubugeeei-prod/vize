#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-xray-runtime-calibration/scripts/install-xray-runtime.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends clang-18 llvm-18 libclang-rt-18-dev lld-18 python3-yaml
