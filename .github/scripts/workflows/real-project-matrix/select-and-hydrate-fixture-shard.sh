#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/scripts/workflows/real-project-matrix/select-and-hydrate-fixture-shard.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
mapfile -t fixture_paths < <(
  node .x/support/compat/fixtures/tool-matrix-report.ts \
    --list-fixture-paths \
    --shard-index "$FIXTURE_SHARD_INDEX" \
    --shard-count "$FIXTURE_SHARD_COUNT"
)
if (( ${#fixture_paths[@]} == 0 )); then
  echo "::error title=Empty fixture shard::shard $FIXTURE_SHARD_INDEX selected no projects"
  exit 1
fi
mkdir -p "$FIXTURE_REPORT_DIR"
printf '%s\n' "${fixture_paths[@]}" > "$FIXTURE_REPORT_DIR/selected-fixtures.txt"
fixtures_csv="$(IFS=,; printf '%s' "${fixture_paths[*]}")"
node .x/support/compat/fixtures/fixture-fetch.ts fetch --jobs 4 --fixtures "$fixtures_csv"
