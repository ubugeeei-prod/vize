#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/04-content-mapper-conformance/scripts/build-packed-content-mapper-runtime.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp run --filter './ffi/node' build:ci
(cd cli/npm/vize && vp pack)
