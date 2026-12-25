#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-vue1-text-document/scripts/select-the-original-vue1-document-source-slice.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
if [[ "$GITHUB_EVENT_NAME" == "merge_group" || "$GITHUB_EVENT_NAME" == "schedule" || "$GITHUB_EVENT_NAME" == "workflow_dispatch" ]]; then
  echo 'selected=true' >> "$GITHUB_OUTPUT"
else
  git diff --name-only "$BASE_SHA" "$GITHUB_SHA" > "$RUNNER_TEMP/vue1-text-document-paths.txt"
  if rg '^(formatter/formatter/src/native_doc(\.rs|/(expression(\.rs|/)|vue1_text(\.rs|/)|document\.rs|printer\.rs))|formatter/formatter/tests/(native_vue1_text_document|fixtures/native-vue1-text-doc-1\.0\.28\.json)|next/l1/src/|shared/shared_lib/src/source_frame\.rs|.x/upstream/forks/oxc_parser/src/|tests/tooling/(native-vue1-text-document-(oracle|capture-workflow)\.test\.ts|support/vue1-(pinned-getter|text-document-judge)\.ts)|tests/_fixtures/reference/vue1/|\.github/actions/test-native-(vue1|historical)-text-document|\.github/workflows/pr-source-checks\.yml)' "$RUNNER_TEMP/vue1-text-document-paths.txt"; then
    echo 'selected=true' >> "$GITHUB_OUTPUT"
  else
    echo 'selected=false' >> "$GITHUB_OUTPUT"
  fi
fi
