#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/check-vize-apps/scripts/build-public-vue-config-apis.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
(cd cli/npm/vize && vp pack) && (cd builders/vite && vp pack)
