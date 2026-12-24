#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/tools/support/launchers/mold-clang.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
# Cargo runs: mold-clang.sh <clang arguments>
# rustc picks the argument style from the name, so it has to end in `-clang`.
# Mold's macOS support is beta: optimized builds keep Apple's linker.
linker="${VIZE_MOLD:-}"
previous=
for argument in "$@"; do
  case "$previous $argument" in
    "-o "*/release/* | "-o "*/ci-opt/*) linker= ;;
    # rustc moves a long command line into a file.
    *" @"*) if [ -f "${argument#@}" ] && grep -qE '/(release|ci-opt)/' "${argument#@}"; then linker=; fi ;;
  esac
  previous="$argument"
done
exec clang ${linker:+"-fuse-ld=$linker"} "$@"
