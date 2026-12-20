#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/scripts/workflows/v1-supported-matrix/qualify-musl-host.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
docker run --rm \
  --env GITHUB_ACTIONS --env GITHUB_JOB --env GITHUB_RUN_ID --env GITHUB_RUN_ATTEMPT \
  --env SOURCE_SHA --env COMPILER_ARCH --env COMPILER_PLATFORM=linux --env COMPILER_LIBC=musl \
  --env COMPILER_BACKEND=vdom --env COMPILER_SOURCE_KIND=sfc-js \
  --env COMPILER_FIXTURE=tests/fixtures/qualification/v1-vdom-five-case \
  --env "OWNER=$(id -u):$(id -g)" --volume "$GITHUB_WORKSPACE:/work" --workdir /work \
  node:24-alpine@sha256:a34ab6d7f6f4813f4d0c5469d74685604b962fbdbf5793a7bc7b4998ecb867c8 \
  sh -eu .github/scripts/workflows/v1-supported-matrix/observe-musl.sh
