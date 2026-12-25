#!/bin/sh
# DO NOT EDIT. Generated from .x/config/pkl/scripts/cli/vize/tests/programs/report-checker-count.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
previous=''
for arg in "$@"; do
  if [ "$previous" = '--checkers' ]; then
    printf '%s\n' "$arg" >> "$VIZE_TEST_CHECKER_LOG"
  fi
  previous="$arg"
done
exit 0
