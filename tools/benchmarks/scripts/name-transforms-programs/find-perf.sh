#!/bin/sh
# DO NOT EDIT. Generated from tools/config/pkl/scripts/tools/benchmarks/scripts/name-transforms-programs/find-perf.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
for file in /usr/lib/linux-tools/*/perf /usr/lib/linux-tools-*/perf; do
  if test -x "$file"; then
    printf '%s' "$file"
    break
  fi
done
