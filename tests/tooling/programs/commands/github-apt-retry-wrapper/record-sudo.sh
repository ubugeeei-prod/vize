#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/tests/tooling/programs/commands/github-apt-retry-wrapper/record-sudo.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
printf "%s\n" "$*" >> "$VIZE_TEST_SUDO_LOG"
exit "${VIZE_TEST_SUDO_STATUS:-0}"
