#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/ci/workflows/08-babel/scripts/install-frozen-source-and-exact-isolated-host-graphs.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
node .x/support/github/vp-install.ts --filter './builders/babel...' --filter './ffi/node...'
npm ci --prefix builders/babel/test/hosts/fixtures/babel7 --ignore-scripts --no-audit --no-fund
npm ci --prefix builders/babel/test/hosts/fixtures/babel8 --ignore-scripts --no-audit --no-fund
for runtime in vdom vapor-rc9 vapor-rc11; do
  npm ci --prefix "builders/babel/test/runtime/fixtures/$runtime" --ignore-scripts --no-audit --no-fund
done
node builders/babel/test/runtime/fixtures/vdom/node_modules/playwright/cli.js install --with-deps chromium
