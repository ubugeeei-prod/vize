#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/actions/test-full-tooling/scripts/hydrate-cli-and-fact-corpus-fixtures-and-install-js-dependencies.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
node tools/support/compat/fixtures/fixture-fetch.ts fetch --jobs 4 --fixtures ant-design-vue,create-vue,layoutit-grid,vue-select,vue-router && vp install --frozen-lockfile --prefer-offline && node tools/support/compat/github/prepare-vue-benchmarks.ts
