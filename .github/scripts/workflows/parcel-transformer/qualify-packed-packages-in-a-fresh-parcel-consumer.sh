#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/parcel-transformer/qualify-packed-packages-in-a-fresh-parcel-consumer.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
test ! -e "$RUNNER_TEMP/parcel-cpu"
mkdir "$RUNNER_TEMP/parcel-cpu"
VIZE_PARCEL_PROFILE_DIR="$RUNNER_TEMP/parcel-cpu" vp run --no-cache --filter './builders/parcel' test:host -- "$RUNNER_TEMP/parcel-proof"
