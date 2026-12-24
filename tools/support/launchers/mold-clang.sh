#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/tools/support/launchers/mold-clang.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
# Cargo runs: mold-clang.sh <clang arguments>
# rustc picks the argument style from the name, so it has to end in `-clang`.
# Mold's macOS support is beta: optimized builds keep Apple's linker.
# Cargo links into <profile>, <profile>/deps, <profile>/examples or <profile>/build/<unit>.
optimized='/(release|ci-opt)/((deps|examples|build/[^/]+)/)?[^/]+$'
linker="${VIZE_MOLD:-}"
previous=
for argument in "$@"; do
  case "$previous $argument" in
    "-o "*) if [[ $argument =~ $optimized ]]; then linker=; fi ;;
    # rustc moves a long command line into a file.
    *" @"*) if [ -f "${argument#@}" ] && grep -A1 -xF -- -o "${argument#@}" | grep -qE "$optimized"; then linker=; fi ;;
  esac
  previous="$argument"
done
exec clang ${linker:+"-fuse-ld=$linker"} "$@"
