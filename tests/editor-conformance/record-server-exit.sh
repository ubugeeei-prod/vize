#!/bin/sh
# DO NOT EDIT. Generated from .x/config/pkl/scripts/tests/editor-conformance/record-server-exit.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
code=0
"$@" || code=$?
printf '{"session":%s,"t":null,"event":"exit","code":%s}\n' "$VIZE_TAP_SESSION" "$code" >> "$VIZE_CONFORMANCE_TRANSCRIPT"
exit "$code"
