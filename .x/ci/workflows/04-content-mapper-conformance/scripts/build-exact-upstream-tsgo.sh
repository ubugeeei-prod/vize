#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/04-content-mapper-conformance/scripts/build-exact-upstream-tsgo.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
go build -tags=noembed -trimpath -o "$RUNNER_TEMP/tsgo" ./cmd/tsc
cp internal/bundled/libs/*.d.ts "$RUNNER_TEMP/"
