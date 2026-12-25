#!/bin/sh
# DO NOT EDIT. Generated from .x/config/pkl/scripts/tests/tooling/programs/process/answer-terminal-prompt.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
test -t 0 || exit 9
printf "Continue? "
read answer
echo "got:$answer"
exit 3
