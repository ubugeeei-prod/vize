#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/test-native-canon/scripts/require-a-known-native-canon-contract-group.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
case "$NATIVE_CANON_GROUP" in
  all|snapshots|vue-projects|cli-diagnostics|beta-editor) ;;
  *) printf 'Unknown native Canon contract group: %s\n' "$NATIVE_CANON_GROUP" >&2; exit 1 ;;
esac
