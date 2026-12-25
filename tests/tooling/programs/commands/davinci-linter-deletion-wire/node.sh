#!/bin/sh
# DO NOT EDIT. Generated from .x/config/pkl/scripts/tests/tooling/programs/commands/davinci-linter-deletion-wire/node.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
printf '%s\n' "$@" > "$RECORDER_ARGUMENTS"
mkdir -p "$2"
printf '{}\n' > "$2/linter-deletion-readiness.json"
