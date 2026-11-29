#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/ci/workflows/03-typecheck-compare/scripts/measure.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
set -euo pipefail
[[ "$PROJECTS" =~ ^((vue|monorepo):[0-9]+|options:[0-9]+:[0-9]+)(,((vue|monorepo):[0-9]+|options:[0-9]+:[0-9]+))*$ ]] && [[ "$RUNS" =~ ^[1-9][0-9]?$ ]]
[[ "$RUNTIME" =~ ^(tsgo|tsrs)$ ]] && [[ "$CHECKERS" =~ ^(auto|1|8)$ ]]
sudo apt-get update -qq && sudo apt-get install -y --no-install-recommends time strace
chmod +x pair-bin/*/vize
node tools/benchmarks/scripts/typecheck-cold-pair.ts \
  --bin base=pair-bin/base/vize --bin head=pair-bin/head/vize \
  --root "$RUNNER_TEMP/pair" --projects "$PROJECTS" --runs "$RUNS" \
  --runtime "$RUNTIME" --checkers "$CHECKERS" $ALLOW $STRACE \
  --label "linux-ext4-$RUNTIME-c$CHECKERS" --out "$RUNNER_TEMP/pair-out" > /dev/null
cat "$RUNNER_TEMP/pair-out/cold-pair-linux-ext4-$RUNTIME-c$CHECKERS.md" >> "$GITHUB_STEP_SUMMARY"
