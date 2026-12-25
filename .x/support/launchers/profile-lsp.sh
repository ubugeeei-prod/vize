#!/bin/sh
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.x/support/launchers/profile-lsp.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -e
if [ "$1" = "lsp" ]; then
  exec @@COMMAND@@ "$@" --profile-json @@PROFILE@@
fi
exec @@COMMAND@@ "$@"
