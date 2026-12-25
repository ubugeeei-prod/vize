#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/pr-js-checks/verify-packaged-direct-child-props-with-source-native-on-node-22.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
capture="$RUNNER_TEMP/direct-child-props-source-11809"
mkdir -p "$capture"
node ffi/node/scripts/native-build-receipt.mjs >"$capture/producer.stdout" 2>"$capture/producer.stderr"
(cd cli/npm/vize && vp pack) >"$capture/cli-pack.stdout" 2>"$capture/cli-pack.stderr"
node .x/support/compat/content-mapper/direct-child-props-11809.ts --capture "$capture" >"$capture/consumer.stdout" 2>"$capture/consumer.stderr"
