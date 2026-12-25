#!/bin/sh
# DO NOT EDIT. Generated from .x/config/pkl/scripts/tests/tooling/support/check-fixtures/process-limit.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
prefix=${1:--}
ulimit "${prefix}u" 2>/dev/null || ulimit "${prefix}p"
