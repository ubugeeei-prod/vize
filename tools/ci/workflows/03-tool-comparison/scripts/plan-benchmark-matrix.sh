#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-tool-comparison/scripts/plan-benchmark-matrix.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
# One job measures every other workload and one the type check at the full
# size; each smaller type-check size gets its own job on the same runner type.
full="$VIZE_TOOL_BENCH_CHECK_FILE_COUNT"
entries="{\"part\":\"tools\",\"name\":\"tools\",\"check\":\"$full\"},{\"part\":\"typecheck\",\"name\":\"typecheck\",\"check\":\"$full\"}"
for size in $(printf '%s' "${VIZE_TOOL_BENCH_CHECK_SCALES:-}" | tr ',' ' '); do
  case "$size" in
    '' | *[!0-9]*)
      echo "check_scales: not a positive SFC count: $size" >&2
      exit 1
      ;;
  esac
  if ! [ "$size" -lt "$full" ]; then
    echo "check_scales: $size is not below check_file_count $full" >&2
    exit 1
  fi
  entries="$entries,{\"part\":\"typecheck\",\"name\":\"typecheck-$size\",\"check\":\"$size\"}"
done
echo "matrix={\"include\":[$entries]}" >> "$GITHUB_OUTPUT"
