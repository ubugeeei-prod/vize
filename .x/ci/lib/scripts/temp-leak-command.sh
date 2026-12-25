#!/bin/sh
# DO NOT EDIT. Generated from tools/config/pkl/scripts/tools/ci/lib/scripts/temp-leak-command.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
command_status=0
"$@" || command_status=$?
times >&3
exit "$command_status"
