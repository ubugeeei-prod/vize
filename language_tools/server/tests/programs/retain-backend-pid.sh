#!/bin/sh
# DO NOT EDIT. Generated from .x/config/pkl/scripts/language_tools/server/tests/programs/retain-backend-pid.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
echo "$$" >> "${0%/*}/backend.pids"
exec cat 3>&1 > /dev/null
