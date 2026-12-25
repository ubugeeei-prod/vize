#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/09-eslint-plugin/scripts/qualify-packed-public-entries-in-an-isolated-consumer.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
set -euo pipefail
vp exec pnpm --dir linter/adapters/oxlint pack --pack-destination "$VIZE_ESLINT_EVIDENCE"
vp exec pnpm --dir linter/adapters/eslint pack --pack-destination "$VIZE_ESLINT_EVIDENCE"
export VIZE_ESLINT_PACKED_CONSUMER="$RUNNER_TEMP/eslint-packed-$SOURCE_SHA"
mkdir -p "$VIZE_ESLINT_PACKED_CONSUMER"
node "$VIZE_CI_FILES/qualify-packed-public-entries-in-an-isolated-consumer.ts"
cp linter/adapters/eslint/test/packed-consumer.ts "$VIZE_ESLINT_PACKED_CONSUMER/consumer.ts"
cp linter/adapters/eslint/test/real-projects.ts "$VIZE_ESLINT_PACKED_CONSUMER/real-projects.ts"
cp linter/adapters/eslint/test/resolve-bridge-provider.ts "$VIZE_ESLINT_PACKED_CONSUMER/resolve-bridge-provider.ts"
export VIZE_ESLINT_PROJECT_ROOT="$GITHUB_WORKSPACE"
export VIZE_ESLINT_PROJECT_EVIDENCE="$VIZE_ESLINT_EVIDENCE/real-projects.json"
export VIZE_ESLINT_PROVIDER_EVIDENCE="$VIZE_ESLINT_EVIDENCE/packed-providers.json"
export VIZE_ESLINT_SOURCE_AUTHORITY="$VIZE_ESLINT_EVIDENCE/source.json"
cp "$VIZE_ESLINT_PACKED_CONSUMER/package.json" "$VIZE_ESLINT_EVIDENCE/packed-package.json"
cp "$VIZE_ESLINT_PACKED_CONSUMER/pnpm-lock.yaml" "$VIZE_ESLINT_EVIDENCE/packed-pnpm-lock.yaml"
cp "$VIZE_ESLINT_PACKED_CONSUMER/pnpm-workspace.yaml" "$VIZE_ESLINT_EVIDENCE/packed-pnpm-workspace.yaml"
(cd "$VIZE_ESLINT_PACKED_CONSUMER" && node --experimental-strip-types consumer.ts) > "$VIZE_ESLINT_EVIDENCE/packed-consumer.json"
node "$VIZE_CI_FILES/qualify-packed-public-entries-in-an-isolated-consumer-2.ts"
