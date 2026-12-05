#!/usr/bin/env bash
set -euo pipefail
test -d "${RUNNER_TEMP}/cached-static-results"
cp "${RUNNER_TEMP}/cached-static-driver/recipe.json" "${RUNNER_TEMP}/cached-static-results/recipe.json"
tar -czf "${RUNNER_TEMP}/cached-static-results.tar.gz" -C "${RUNNER_TEMP}" cached-static-results
