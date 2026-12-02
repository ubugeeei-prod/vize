// Closed source identities, independent of observed workflow executions.
const jobs: Record<string, string[]> = {
  ".github/workflows/check.yml": [
    "iteration-plan",
    "pr-source-checks",
    "instruction-counts",
    "level-dependency-direction",
    "nix-flake",
    "fmt-rust",
    "check-js",
    "semver-checks",
    "security-audit",
    "node-engine-compat",
    "check-vize-apps",
    "vue-parity",
    "full-qualification",
    "full-js-report",
    "coverage",
    "source-coverage",
    "test-report",
    "qualified-source",
    "level-deletion-audit",
    "legacy-deletion-guard",
    "qualified-source-final",
  ],
  ".github/workflows/pr-source-checks.yml": [
    "source-report",
    "nuxt-module-qualification",
    "pr-source-plan",
    "wasm-release-check",
    "affected-tooling-cli",
    "affected-tooling",
    "affected-tooling-report",
    "ci-selection-tests",
    "canonical-corpus",
    "pr-rust-source",
    "pr-rust-products",
    "pr-js-packages",
    "pr-native-runtime",
    "pr-playground-test",
  ],
  ".github/workflows/08-nuxt-vite-products.yml": [
    "nuxt2-webpack",
    "nuxt2-bridge",
    "nuxt-modern-vite",
    "nuxt4-styles",
    "vite-plus-types",
  ],
  ".github/workflows/08-nuxt2-module.yml": ["nuxt2-module-build"],
  ".github/workflows/08-nuxt2-bridge.yml": ["nuxt2-bridge-module-build"],
  ".github/workflows/08-nuxt3-module.yml": ["nuxt3-module-build"],
  ".github/workflows/08-nuxt-styles.yml": ["plan", "nuxt-style-build"],
  ".github/workflows/08-vite-plus-types.yml": ["real-vite-plugin-types"],
  ".github/workflows/full-source-cli.yml": ["cli"],
  ".github/workflows/07-canonical-corpus.yml": ["canonical-observers", "davinci-dom-corpus"],
  ".github/workflows/pr-rust-checks.yml": [
    "merge-rust-differential",
    "pr-rust-build",
    "rust-source-report",
  ],
  ".github/workflows/pr-rust-differential.yml": ["differential"],
  ".github/workflows/pr-rust-products.yml": [
    "pr-rust-shard",
    "rust-feature-tests",
    "rust-product-report",
  ],
  ".github/workflows/pr-js-checks.yml": [
    "pr-js-package-tests",
    "pr-oxlint-project-qualification",
    "pr-oxlint-windows-json-config",
    "pr-js-package-conformance",
  ],
  ".github/workflows/level-instruction-counts.yml": ["instruction-counts", "sfc-parse"],
  ".github/workflows/07-level-dependencies.yml": ["level-dependencies"],
  ".github/workflows/full-qualification.yml": [
    "v1-supported-matrix",
    "full-source-cli",
    "tooling-plan",
    "test-scripts",
    "test-scripts-gate",
    "build-js-packages",
    "full-js-package-tests",
    "full-js-original-project",
    "test-js-packages",
    "full-rust-workspace",
    "full-rust-report",
    "differential-acceptance",
    "rust-clippy-portability",
    "rust-davinci-allocations",
    "rust-native-differential",
    "clippy-and-test",
    "rust-feature-tests",
    "playground-test",
    "editor-extensions",
    "editor-host-smoke",
    "nuxt-module-qualification",
    "branch-coverage",
  ],
  ".github/workflows/v1-supported-matrix.yml": ["inventory-contract", "admission"],
  ".github/workflows/02-v1-admission.yml": ["admission"],
  ".github/workflows/full-tooling-plan.yml": ["plan"],
  ".github/workflows/01-rust-feature-tests.yml": ["rust-feature-plan", "rust-feature-tests"],
  ".github/workflows/level-deletion-readiness.yml": ["deletion-readiness"],
};
const conditions: Record<string, Record<string, string>> = {
  ".github/workflows/check.yml": {
    "pr-source-checks":
      "${{ github.event_name == 'pull_request' || github.event_name == 'merge_group' }}",
    "instruction-counts":
      "${{ github.event_name == 'pull_request' || github.event_name == 'merge_group' || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "nix-flake":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "semver-checks":
      "${{ github.event_name == 'workflow_dispatch' && (startsWith(github.ref, 'refs/heads/release/v') || startsWith(github.ref, 'refs/tags/v')) }}",
    "vue-parity":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "full-qualification":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "full-js-report":
      "${{ always() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
    coverage: "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "source-coverage":
      "${{ github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && !(inputs.release-qualification && (startsWith(github.ref, 'refs/heads/release/v') || startsWith(github.ref, 'refs/tags/v')))) }}",
    "test-report":
      "${{ always() && (github.event_name == 'pull_request' || github.event_name == 'merge_group') }}",
    "qualified-source": "${{ !cancelled() && needs.iteration-plan.outputs.full == 'true' }}",
    "qualified-source-final":
      "${{ always() && !cancelled() && needs.iteration-plan.outputs.full == 'true' }}",
    "level-deletion-audit":
      "${{ !cancelled() && needs.iteration-plan.outputs.audit-required == 'true' && needs.qualified-source.result == 'success' }}",
    "legacy-deletion-guard":
      "${{ always() && (github.event_name == 'pull_request' || github.event_name == 'merge_group') }}",
  },
  ".github/workflows/pr-source-checks.yml": {
    "source-report": "${{ always() && !contains(needs.*.result, 'cancelled') }}",
    "nuxt-module-qualification": "${{ github.event_name == 'merge_group' }}",
    "pr-source-plan":
      "${{ github.event_name == 'pull_request' || github.event_name == 'merge_group' }}",
    "affected-tooling": "${{ needs.pr-source-plan.outputs.affected-tooling == 'true' }}",
    "affected-tooling-report": "${{ always() && !contains(needs.*.result, 'cancelled') }}",
    "canonical-corpus":
      "${{ !cancelled() && needs.pr-source-plan.result == 'success' && needs.pr-source-plan.outputs.canonical-corpus == 'true' }}",
    "pr-rust-source":
      "${{ github.event_name == 'pull_request' || github.event_name == 'merge_group' }}",
    "pr-rust-products":
      "${{ github.event_name == 'pull_request' || github.event_name == 'merge_group' }}",
    "pr-js-packages":
      "${{ github.event_name == 'pull_request' || github.event_name == 'merge_group' }}",
    "pr-playground-test":
      "${{ github.event_name == 'pull_request' || github.event_name == 'merge_group' }}",
  },
  ".github/workflows/08-nuxt-styles.yml": {
    "nuxt-style-build": "${{ needs.plan.outputs.nuxt == 'true' }}",
  },
  ".github/workflows/07-canonical-corpus.yml": { "davinci-dom-corpus": "${{ always() }}" },
  ".github/workflows/pr-rust-checks.yml": {
    "rust-source-report": "${{ always() && !contains(needs.*.result, 'cancelled') }}",
    "merge-rust-differential": "${{ github.event_name == 'merge_group' && inputs.run-rust }}",
    "pr-rust-build": "${{ inputs.run-rust }}",
  },
  ".github/workflows/pr-rust-differential.yml": {
    differential: "${{ github.event_name == 'merge_group' && inputs.run-rust }}",
  },
  ".github/workflows/pr-rust-products.yml": {
    "rust-product-report": "${{ always() && !contains(needs.*.result, 'cancelled') }}",
    "pr-rust-shard": "${{ inputs.run-rust }}",
    "rust-feature-tests": "${{ inputs.run-rust && fromJSON(inputs.rust-plan).featureTests }}",
  },
  ".github/workflows/pr-js-checks.yml": {
    "pr-oxlint-project-qualification": "${{ inputs.run-original-project }}",
    "pr-oxlint-windows-json-config":
      "${{ inputs.run-js && contains(fromJSON(inputs.js-plan).matrix.group, 'oxlint') }}",
  },
  ".github/workflows/full-qualification.yml": {
    "v1-supported-matrix":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "full-source-cli":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "tooling-plan":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "test-scripts":
      "${{ !cancelled() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
    "test-scripts-gate":
      "${{ always() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
    "build-js-packages":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "full-js-package-tests":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "full-js-original-project":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "test-js-packages":
      "${{ always() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
    "full-rust-workspace":
      "${{ !cancelled() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
    "full-rust-report":
      "${{ always() && !cancelled() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
    "differential-acceptance":
      "${{ always() && !cancelled() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
    "rust-clippy-portability":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "rust-davinci-allocations":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "rust-native-differential":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "clippy-and-test":
      "${{ always() && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') }}",
    "rust-feature-tests":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "playground-test":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "editor-extensions":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "editor-host-smoke":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
    "branch-coverage":
      "${{ github.event_name == 'schedule' || github.event_name == 'workflow_dispatch' }}",
  },
  ".github/workflows/01-rust-feature-tests.yml": { "rust-feature-tests": "${{ success() }}" },
};
const callees: Record<string, Record<string, string>> = {
  ".github/workflows/check.yml": {
    "pr-source-checks": "./.github/workflows/pr-source-checks.yml",
    "instruction-counts": "./.github/workflows/level-instruction-counts.yml",
    "level-dependency-direction": "./.github/workflows/07-level-dependencies.yml",
    "full-qualification": "./.github/workflows/full-qualification.yml",
    "level-deletion-audit": "./.github/workflows/level-deletion-readiness.yml",
  },
  ".github/workflows/pr-source-checks.yml": {
    "nuxt-module-qualification": "./.github/workflows/08-nuxt-vite-products.yml",
    "affected-tooling-cli": "./.github/workflows/full-source-cli.yml",
    "canonical-corpus": "./.github/workflows/07-canonical-corpus.yml",
    "pr-rust-source": "./.github/workflows/pr-rust-checks.yml",
    "pr-rust-products": "./.github/workflows/pr-rust-products.yml",
    "pr-js-packages": "./.github/workflows/pr-js-checks.yml",
  },
  ".github/workflows/08-nuxt-vite-products.yml": {
    "nuxt2-webpack": "./.github/workflows/08-nuxt2-module.yml",
    "nuxt2-bridge": "./.github/workflows/08-nuxt2-bridge.yml",
    "nuxt-modern-vite": "./.github/workflows/08-nuxt3-module.yml",
    "nuxt4-styles": "./.github/workflows/08-nuxt-styles.yml",
    "vite-plus-types": "./.github/workflows/08-vite-plus-types.yml",
  },
  ".github/workflows/pr-rust-checks.yml": {
    "merge-rust-differential": "./.github/workflows/pr-rust-differential.yml",
  },
  ".github/workflows/full-qualification.yml": {
    "v1-supported-matrix": "./.github/workflows/v1-supported-matrix.yml",
    "full-source-cli": "./.github/workflows/full-source-cli.yml",
    "tooling-plan": "./.github/workflows/full-tooling-plan.yml",
    "rust-feature-tests": "./.github/workflows/01-rust-feature-tests.yml",
    "nuxt-module-qualification": "./.github/workflows/08-nuxt-vite-products.yml",
  },
  ".github/workflows/v1-supported-matrix.yml": {
    admission: "./.github/workflows/02-v1-admission.yml",
  },
};
export const jobContracts: Record<
  string,
  Record<string, { condition: string | null; uses: string | null }>
> = Object.fromEntries(
  Object.entries(jobs).map(([file, ids]) => [
    file,
    Object.fromEntries(
      ids.map((id) => [
        id,
        { condition: conditions[file]?.[id] ?? null, uses: callees[file]?.[id] ?? null },
      ]),
    ),
  ]),
);

// Reusable input bindings are source policy, not caller-controlled observations.
export const callBindings: Record<string, Record<string, unknown>> = {
  ".github/workflows/08-nuxt-vite-products.yml/nuxt4-styles": {
    "retirement-full": "${{ inputs.retirement-full }}",
    "qualification-namespace": "${{ inputs.qualification-namespace }}",
  },
  ".github/workflows/check.yml/full-qualification": {
    "compare-rust-test-profile": "${{ inputs.compare-rust-test-profile == true }}",
    "retirement-full": "${{ needs.iteration-plan.outputs.retirement-full == 'true' }}",
  },
  ".github/workflows/check.yml/level-deletion-audit": {
    "audit-mode":
      "${{ github.event_name == 'merge_group' && 'queue-candidate' || 'independent-source' }}",
    "qualified-source": true,
    "qualified-plan-sha256": "${{ needs.iteration-plan.outputs.qualified-plan-sha256 }}",
    "qualified-closure-sha256": "${{ needs.iteration-plan.outputs.qualified-closure-sha256 }}",
  },
  ".github/workflows/full-qualification.yml/v1-supported-matrix": {
    enforce_complete: true,
  },
  ".github/workflows/full-qualification.yml/nuxt-module-qualification": {
    "retirement-full": "${{ inputs.retirement-full }}",
    "qualification-namespace": "${{ inputs.retirement-full && '-retirement-full' || '' }}",
  },
  ".github/workflows/full-qualification.yml/full-source-cli": {
    "qualification-namespace": "${{ inputs.retirement-full && '-retirement-full' || '' }}",
  },
  ".github/workflows/pr-rust-checks.yml/merge-rust-differential": {
    "run-rust": "${{ inputs.run-rust }}",
    "rust-plan": "${{ inputs.rust-plan }}",
  },
  ".github/workflows/pr-source-checks.yml/pr-rust-source": {
    "run-rust": true,
    "rust-plan": "${{ needs.pr-source-plan.outputs.rust-plan }}",
    "run-source-contracts": "${{ needs.pr-source-plan.outputs.source-contracts == 'true' }}",
  },
  ".github/workflows/pr-source-checks.yml/pr-rust-products": {
    "run-rust": true,
    "rust-plan": "${{ needs.pr-source-plan.outputs.rust-plan }}",
  },
  ".github/workflows/pr-source-checks.yml/pr-js-packages": {
    "run-js": "${{ needs.pr-source-plan.outputs.js == 'true' }}",
    "run-original-project": false,
    "js-plan": "${{ needs.pr-source-plan.outputs.js-plan }}",
  },
  ".github/workflows/v1-supported-matrix.yml/admission": {
    candidate_sha: "${{ github.event.pull_request.head.sha || github.sha }}",
    enforce_complete: "${{ inputs.enforce_complete }}",
  },
  ".github/workflows/08-nuxt-vite-products.yml/nuxt2-webpack": {
    "qualification-namespace": "${{ inputs.qualification-namespace }}",
  },
  ".github/workflows/08-nuxt-vite-products.yml/nuxt2-bridge": {
    "qualification-namespace": "${{ inputs.qualification-namespace }}",
  },
  ".github/workflows/08-nuxt-vite-products.yml/nuxt-modern-vite": {
    "qualification-namespace": "${{ inputs.qualification-namespace }}",
  },
  ".github/workflows/08-nuxt-vite-products.yml/vite-plus-types": {
    "qualification-namespace": "${{ inputs.qualification-namespace }}",
  },
};
