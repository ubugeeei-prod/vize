#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.x/ci/commands/github/zig-musl/cc.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail

name=${0##*/}
target=${name#zig-cc-}
args=()
while (($#)); do
  case "$1" in
    --target=*) shift ;;
    --target)
      shift
      if (($#)); then shift; fi
      ;;
    *) args+=("$1"); shift ;;
  esac
done

exec zig cc -target "$target" "${args[@]}"
