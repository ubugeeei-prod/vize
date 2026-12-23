#!/usr/bin/env bash
# DO NOT EDIT. Generated from tools/config/pkl/scripts/.github/scripts/workflows/v1-supported-matrix/verify-qualification-contracts.sh.pkl.
# Edit the Pkl source and run `node tools/commands/generate/repository-config.ts`.
node --test \
  tests/tooling/v1-glyph-five-case.test.ts \
  tests/tooling/v1-patina-five-case.test.ts \
  tests/tooling/v1-check-five-case.test.ts \
  tests/tooling/v1-vite-five-case.test.ts \
  tests/tooling/v1-musea-five-case.test.ts \
  tests/tooling/v1-musea-mcp-five-case.test.ts \
  tests/tooling/v1-musea-nuxt-five-case.test.ts \
  tests/tooling/v1-musea-editor-five-case.test.ts \
  tests/tooling/v1-nuxt-five-case.test.ts \
  tests/tooling/v1-nuxt2-five-case.test.ts \
  tests/tooling/v1-lsp-five-case.test.ts \
  tests/tooling/v1-editor-five-case.test.ts \
  tests/tooling/v1-supported-matrix.test.ts \
  tests/tooling/v1-exact-candidate.test.ts \
  tests/tooling/v1-five-case-receipts.test.ts \
  tests/tooling/v1-admission.test.ts \
  tests/tooling/v1-qualification-admission.test.ts \
  tests/tooling/full-qualification-release-channel.test.ts \
  tests/tooling/v1-compiler-five-case.test.ts \
  tests/tooling/v1-compiler-five-case-families.test.ts \
  tests/tooling/v1-compiler-five-case-vapor.test.ts
node tools/support/typescript/check-project.ts tools/tsconfig.json
node tools/support/typescript/check-project.ts tests/tsconfig.json
