#!/bin/sh
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.x/commands/fixtures/project_deadline/programs/exited-leader.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
sleep 30 &
child=$!
cat /proc/$child/stat > "$1"
printf 'leader-exited'
exit 0
