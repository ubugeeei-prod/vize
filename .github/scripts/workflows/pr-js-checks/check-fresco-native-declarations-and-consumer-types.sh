#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/pr-js-checks/check-fresco-native-declarations-and-consumer-types.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
vp run --filter './tui/native' check:generated && vp run --filter './tui/native' check:types
