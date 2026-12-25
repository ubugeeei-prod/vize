#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/05-editor-conformance/scripts/hydrate-pinned-create-vue-fixture-for-the-original-real-host-suite.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/support/compat/fixtures/fixture-fetch.ts fetch --jobs 1 --fixtures create-vue
test "$(git rev-parse HEAD:tests/_fixtures/_git/create-vue)" = \
  "$(git -C tests/_fixtures/_git/create-vue rev-parse HEAD)"
