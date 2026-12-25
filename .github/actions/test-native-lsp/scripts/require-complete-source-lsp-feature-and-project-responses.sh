#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-lsp/scripts/require-complete-source-lsp-feature-and-project-responses.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
unset VIZE_TEST_DISABLE_TSGO
node --test --test-concurrency=1 \
  tests/tooling/canon-type-admission.test.ts \
  tests/tooling/canon-global-ref-admission.test.ts \
  tests/tooling/lsp-type-admission.test.ts \
  tests/tooling/lsp-versioned-lint-manifest.test.ts \
  tests/tooling/lsp-code-action-utf16-fix-history.test.ts \
  tests/tooling/lsp-global-declaration-fix-history.test.ts \
  tests/tooling/lsp-pending-virtual-source.test.ts \
  tests/tooling/lsp-vue-language-tools-oracles.test.ts \
  tests/tooling/lsp-editor-feature-isolation.test.ts \
  tests/tooling/lsp-jsdoc-twin-watch.test.ts \
  tests/tooling/lsp-local-completion-resolve.test.ts \
  tests/tooling/lsp-local-completion-ownership.test.ts \
  tests/tooling/lsp-preprocessor-colors.test.ts \
  tests/tooling/lsp-experimental-router-params.test.ts \
  tests/tooling/lsp-experimental-router-variable-roots.test.ts \
  tests/tooling/router-experimental-transport.test.ts \
  tests/tooling/lsp-html-void-examples.test.ts \
  tests/tooling/lsp-html-element-hover.test.ts \
  tests/tooling/lsp-diagnostics-lifecycle.test.ts \
  tests/tooling/lsp-type-diagnostic-retention.test.ts \
  tests/tooling/lsp-script-syntax-prompt.test.ts \
  tests/tooling/lsp-implementation-capability.test.ts \
  tests/tooling/lsp-editor-jsconfig.test.ts \
  tests/tooling/lsp-package-private-imports.test.ts \
  tests/tooling/lsp-package-private-imports-js.test.ts \
  tests/tooling/lsp-project-navigation-8013.test.ts \
  tests/tooling/lsp-workspace-semantic.test.ts \
  tests/tooling/lsp-overlay-graph-reuse.test.ts \
  tests/tooling/lsp-file-rename-workspace.test.ts
