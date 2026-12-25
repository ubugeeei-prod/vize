#!/bin/sh
# DO NOT EDIT. Generated from tools/config/pkl/scripts/tools/commands/fixtures/project_deadline/programs/exited-leader.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
sleep 30 &
child=$!
cat /proc/$child/stat > "$1"
printf 'leader-exited'
exit 0
