#!/bin/sh
# DO NOT EDIT. Generated from .x/config/pkl/scripts/typechecker/typechecker/tests/programs/observe-checker-options.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
for arg in "$@"; do
  if [ "$arg" = "--checkers" ]; then
    echo "error TS5023: Unknown compiler option '--checkers'."
    exit 1
  fi
done
exit 0
