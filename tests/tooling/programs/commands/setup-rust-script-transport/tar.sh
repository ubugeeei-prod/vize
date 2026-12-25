#!/bin/bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/tests/tooling/programs/commands/setup-rust-script-transport/tar.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
printf "%s\n" "$*" >> "$TAR_LOG"
exec /usr/bin/tar "$@"
