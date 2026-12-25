#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-vitest/scripts/build-both-source-configuration-adapters.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
(cd cli/npm/vize && vp pack)
(cd builders/vite && vp pack)
