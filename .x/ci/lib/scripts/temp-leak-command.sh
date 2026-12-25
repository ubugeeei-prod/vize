#!/bin/sh
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.x/ci/lib/scripts/temp-leak-command.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
command_status=0
"$@" || command_status=$?
times >&3
exit "$command_status"
