#!/bin/bash
# boxpy.sh <local .py> [args]: run a Python file on my Testbox
f=$1; shift; exec bash /private/tmp/claude-501/s/247309715864/scratchpad/l/box.sh "echo $(base64 < $f | tr -d '\n') | base64 -d > \$HOME/abx/$(basename $f); python3 \$HOME/abx/$(basename $f) $*"
