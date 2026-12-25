#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-vue2-scriptless-sfc/scripts/select-the-original-whole-vue2-sfc-source-slice.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
if [[ "$GITHUB_EVENT_NAME" == "merge_group" || "$GITHUB_EVENT_NAME" == "schedule" || "$GITHUB_EVENT_NAME" == "workflow_dispatch" ]]; then
  echo 'selected=true' >> "$GITHUB_OUTPUT"
else
  git diff --name-only "$BASE_SHA" "$GITHUB_SHA" > "$RUNNER_TEMP/vue2-whole-sfc-paths.txt"
  if rg '^(Cargo\.(toml|lock)$|(shared/shared_lib|next/l1)/(src/|Cargo\.toml$)|\.x/upstream/forks/oxc[^/]*/|formatter/formatter/(Cargo\.toml$|src/(native_doc(\.rs|/)|lib\.rs$)|tests/(native_vue2_scriptless_sfc|native_vue2_sfc_diagnostics_drop|fixtures/native-vue2-scriptless-sfc-2\.7\.16\.json))|tests/_fixtures/reference/vue2/|tests/tooling/(native-vue2-scriptless-sfc-oracle\.test\.ts|support/vue2-whole-sfc-(oracle|observations)\.ts|support/vue2-pinned)|\.github/actions/(test-native-vue2-scriptless-sfc|test-native-historical-sfc-documents)/|\.github/workflows/pr-source-checks\.yml)' "$RUNNER_TEMP/vue2-whole-sfc-paths.txt"; then
    echo 'selected=true' >> "$GITHUB_OUTPUT"
  else
    echo 'selected=false' >> "$GITHUB_OUTPUT"
  fi
fi
