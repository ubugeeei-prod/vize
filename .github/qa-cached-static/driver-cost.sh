#!/usr/bin/env bash
set -euo pipefail
DRIVER="${RUNNER_TEMP}/cached-static-driver"
OUT="${RUNNER_TEMP}/cached-static-results"
mkdir -p "$OUT" "${RUNNER_TEMP}/cached-static-binaries"
export CACHED_STATIC_OUT="$OUT"
export CACHED_STATIC_DRIVER="$DRIVER"
export CACHED_STATIC_WORKFLOW_SHA="$GITHUB_SHA"
test "$CACHED_STATIC_WORKFLOW_SHA" = "$(cat "$DRIVER/driver-commit.txt")"
python3 "$DRIVER/reuse-full.py"
# Reject inherited overrides; each world provisions the original locked SDK.
for runtime_var in CORSA_PATH CORSA_EXECUTABLE TSGO_PATH TSGO_EXECUTABLE TSRS_PATH TSRS_EXECUTABLE; do
  [[ ! -v $runtime_var ]]
done
OWN_RUNTIME_PATH=''
test "$(cargo llvm-cov --version)" = 'cargo-llvm-cov 0.8.7'
cargo nextest --version | grep -F 'cargo-nextest 0.9.146 '
for world in before after; do
  revision="$(node -e 'const fs=require("fs");const r=JSON.parse(fs.readFileSync(process.argv[1]));process.stdout.write(r[process.argv[2]])' "$DRIVER/recipe.json" "$world")"
  git checkout --detach "$revision"
  test "$(git rev-parse HEAD)" = "$revision"
  git diff --exit-code
  git diff --cached --exit-code
  mkdir -p "$OUT/$world"
  # The Actions revision remains immutable above. Product witnesses require
  # their actual checked-out source context, including the original equality.
  export GITHUB_SHA="$revision"
  test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
  if test -n "${CORSA_PATH:-}"; then test "$CORSA_PATH" = "$OWN_RUNTIME_PATH"; fi
  if test -f target/nextest/full/native-runtime-provider.json; then
    mv target/nextest/full/native-runtime-provider.json "$OUT/$world/prior-native-runtime-provider.json"
  fi
  # Clear only this driver's previously bound CORSA_PATH for fresh original
  # default selection, not a caller override. Other aliases remain absent.
  env -u CORSA_PATH node tools/support/compat/github/full-rust-runtime.ts
  OWN_RUNTIME_PATH="$(node -e 'const fs=require("fs");process.stdout.write(JSON.parse(fs.readFileSync(process.argv[1])).executable.path)' target/nextest/full/native-runtime-provider.json)"
  export CORSA_PATH="$OWN_RUNTIME_PATH"
  node "$DRIVER/observe.mjs" environment "$world"
  # Remove only old JUnit reports; preserve the native runtime provider.
  for junit in target/nextest/full/junit.xml target/llvm-cov-target/nextest/full/junit.xml; do
    if test -f "$junit"; then mv "$junit" "$OUT/$world/stale-$(echo "$junit" | tr / -)"; fi
  done
  # The actual original selected RED/GREEN pair is retained in immutable
  # run 47548019516; this successor does not repeat that completed pair.
  # The original successful full coverage is verified and retained above.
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
