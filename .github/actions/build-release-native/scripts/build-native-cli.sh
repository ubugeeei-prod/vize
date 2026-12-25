#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/build-release-native/scripts/build-native-cli.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
args=(build "$RELEASE_TARGET")
if [[ "$RELEASE_CROSS_COMPILE" == true ]]; then args+=(--cross-compile); fi
node .x/support/github/native-cli.ts "${args[@]}"
