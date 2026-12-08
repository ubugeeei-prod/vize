#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/04-typechecker-native-phases/scripts/qualify-declared-template-emits-and-config-scoped-vue-helpers-in-the-sou.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
[[ "$GITHUB_WORKFLOW_SHA" =~ ^[0-9a-f]{40}$ ]] && git fetch --no-tags origin "$GITHUB_WORKFLOW_SHA"
native_driver_root="$(mktemp -d "$RUNNER_TEMP/native-source-driver-XXXXXX")"
for helper in tools/benchmarks/scripts/typechecker-native-source-recipe.mjs tools/benchmarks/scripts/typechecker-native-release-metadata.mjs tools/support/ci/generated-header.ts; do
  mkdir -p "$native_driver_root/$(dirname "$helper")"
  git show "$GITHUB_WORKFLOW_SHA:$helper" > "$native_driver_root/$helper"
done
if [[ "$GITHUB_EVENT_NAME" == workflow_dispatch ]]; then
  [[ "$HISTORICAL_PROJECTION_RECEIPT" == true && "$SOURCE_SHA" == "$DRIVER_SHA" ]]
  recipe=""
else
  recipe="$(node "$native_driver_root/tools/benchmarks/scripts/typechecker-native-source-recipe.mjs")"
fi
if [[ -n "$recipe" ]]; then
  if [[ "$(node "$VIZE_CI_FILES/has-tsconfig-capture.cjs")" != true ]]; then
    unset VIZE_TSCONFIG_TYPES_CAPTURE
  fi
  unset GH_TOKEN
  export VIZE_NATIVE_RECIPE_FILES="$RUNNER_TEMP/native-source-files"
  bash --noprofile --norc -e -o pipefail "$recipe"
else
  export VIZE_NATIVE_RECIPE_FILES="$VIZE_CI_FILES"
  bash --noprofile --norc -e -o pipefail "$VIZE_CI_FILES/run-native-qualification.sh"
fi
