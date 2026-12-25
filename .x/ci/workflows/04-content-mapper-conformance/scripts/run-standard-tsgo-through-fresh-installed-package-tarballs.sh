#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/04-content-mapper-conformance/scripts/run-standard-tsgo-through-fresh-installed-package-tarballs.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/commands/release/npm/smoke-release-install.ts --prepare-manifests --content-mapper-checks --content-mapper-launch-checks \
  ffi/node ffi/node/npm/* \
  cli/npm/vize
