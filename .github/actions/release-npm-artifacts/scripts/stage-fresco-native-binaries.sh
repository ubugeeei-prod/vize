#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/release-npm-artifacts/scripts/stage-fresco-native-binaries.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/support/github/clean-node-binaries.ts tui/native
node .x/support/github/collect-native-artifacts.ts tui/native/artifacts tui/native fresco-native
