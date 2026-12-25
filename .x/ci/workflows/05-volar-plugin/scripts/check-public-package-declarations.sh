#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/05-volar-plugin/scripts/check-public-package-declarations.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node "$RUNNER_TEMP/volar-plugin-deps/node_modules/typescript/bin/tsc" \
  --ignoreConfig \
  --strict \
  --noEmit \
  --module NodeNext \
  --moduleResolution NodeNext \
  --target ESNext typechecker/adapters/volar/src/index.d.ts
