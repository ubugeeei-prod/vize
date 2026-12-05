#!/usr/bin/env bash
set -euo pipefail
DRIVER="${RUNNER_TEMP}/cached-static-driver"
OUT="${RUNNER_TEMP}/cached-static-results"
mkdir -p "$OUT" "${RUNNER_TEMP}/cached-static-binaries"
export CACHED_STATIC_OUT="$OUT"
export CACHED_STATIC_DRIVER="$DRIVER"
node "$DRIVER/observe.mjs" environment initial
test "$(cargo llvm-cov --version)" = 'cargo-llvm-cov 0.8.7'
cargo nextest --version | grep -F 'cargo-nextest 0.9.146 '
for world in before after; do
  revision="$(node -e 'const fs=require("fs");const r=JSON.parse(fs.readFileSync(process.argv[1]));process.stdout.write(r[process.argv[2]])' "$DRIVER/recipe.json" "$world")"
  git checkout --detach "$revision"
  test "$(git rev-parse HEAD)" = "$revision"
  git diff --exit-code
  git diff --cached --exit-code
  mkdir -p "$OUT/$world"
  node "$DRIVER/observe.mjs" environment "$world"
  # Remove only old JUnit reports; preserve the native runtime provider.
  for junit in target/nextest/full/junit.xml target/llvm-cov-target/nextest/full/junit.xml; do
    if test -f "$junit"; then mv "$junit" "$OUT/$world/stale-$(echo "$junit" | tr / -)"; fi
  done
  set +e
  cargo llvm-cov nextest --workspace --profile full --test-threads 8 \
    -E 'test(=l4_recorded_links::recorded_cached_trees_keep_deep_links_on_a_small_stack)' \
    --json --summary-only --output-path "$OUT/$world/coverage-summary.json" \
    >"$OUT/$world/coverage.stdout" 2>"$OUT/$world/coverage.stderr"
  code=$?
  set -e
  printf '%s\n' "$code" >"$OUT/$world/coverage.exit"
  for junit in target/nextest/full/junit.xml target/llvm-cov-target/nextest/full/junit.xml; do
    if test -f "$junit"; then cp "$junit" "$OUT/$world/$(echo "$junit" | tr / -)"; fi
  done
  node "$DRIVER/observe.mjs" junit "$world"
  if test "$world" = after; then
    mkdir -p "$OUT/full-after"
    for junit in target/nextest/full/junit.xml target/llvm-cov-target/nextest/full/junit.xml; do
      if test -f "$junit"; then mv "$junit" "$OUT/full-after/stale-selected-$(echo "$junit" | tr / -)"; fi
    done
    set +e
    vp run --workspace-root coverage:source >"$OUT/full-after/coverage.stdout" 2>"$OUT/full-after/coverage.stderr"
    full_code=$?
    set -e
    printf '%s\n' "$full_code" >"$OUT/full-after/coverage.exit"
    for junit in target/nextest/full/junit.xml target/llvm-cov-target/nextest/full/junit.xml; do
      if test -f "$junit"; then cp "$junit" "$OUT/full-after/$(echo "$junit" | tr / -)"; fi
    done
    if test -f target/llvm-cov/source-summary.json; then cp target/llvm-cov/source-summary.json "$OUT/full-after/source-summary.json"; fi
    set +e
    bash .github/scripts/workflows/check/verify-source-coverage-summary.sh >"$OUT/full-after/threshold.stdout" 2>"$OUT/full-after/threshold.stderr"
    threshold_code=$?
    set -e
    printf '%s\n' "$threshold_code" >"$OUT/full-after/threshold.exit"
    node "$DRIVER/observe.mjs" full
  fi
  mkdir -p crates/vize_atelier_dom/examples
  cp "$DRIVER/observer.rs" crates/vize_atelier_dom/examples/cached_static_pair_observer_20261206.rs
  RUSTFLAGS='-C target-cpu=x86-64' SOURCE_DATE_EPOCH=1795532544 \
    cargo build --locked --profile ci-opt -p vize_atelier_dom \
    --features davinci_harness/instruction-counts \
    --example cached_static_pair_observer_20261206 --message-format=json \
    >"$OUT/$world/cost-build.jsonl" 2>"$OUT/$world/cost-build.stderr"
  node "$DRIVER/observe.mjs" retain "$world"
  rm crates/vize_atelier_dom/examples/cached_static_pair_observer_20261206.rs
  git diff --exit-code
done
node "$DRIVER/observe.mjs" measure
