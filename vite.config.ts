import type { UserConfig } from "vite-plus";
import { defineConfig } from "vite-plus";
import { floatingPromiseTestPatterns } from "./tools/config/vite-plus/task-inputs.ts";
import { taskCatalog } from "./tools/config/vite-plus/task-groups.ts";
import { rootBuildTaskPlugin } from "./tools/config/vite-plus/task-helpers.ts";
import { rustRoots } from "./tools/support/repository-layout.ts";

const localGeneratedIgnorePatterns = [
  ".cache/**",
  "**/scripts/package-tasks.cjs",
  ".direnv/**",
  "editors/vscode/.vscode-test/**",
  "npm/fresco-native/index.d.ts",
  "target/**",
];
const testOutputIgnorePattern = ["**", "target", "vize-tests", "**"].join("/");
/**
 * The VS Code / Neovim real-server scenario file carries deliberate authored
 * defects (a `vue/no-multi-spaces` warning next to a prop type error) that the
 * editor tests fix and re-read at runtime. Formatting it would erase the very
 * diagnostic the scenario asserts on.
 */
const editorScenarioFixtureIgnorePattern =
  "editors/vscode/test-fixtures/extension-host/real-vue/src/Scenario.vue";

/**
 * The VS Code extension lints itself from `editors/vscode` with its own
 * isolated toolchain, and Vite+ merges these root ignore patterns into that
 * nested run. Ignoring `editors/vscode/**` wholesale would leave the extension
 * with nothing to lint, so only its generated output and deliberately unlinted
 * fixtures/vendored plugin sources are excluded here.
 */
const vscodeExtensionLintIgnorePatterns = [
  "editors/vscode/dist/**",
  "editors/vscode/test-fixtures/**",
  "editors/vscode/typescript-vue-plugin/**",
];

/**
 * Oxfmt 0.61 formats Markdown tables containing translated prose and literal
 * pipe characters as if every pipe were a column separator. Keep authored
 * documentation, parser/benchmark fixtures, and generated Playwright output
 * byte-stable.
 */
const formatterSensitiveContentIgnorePatterns = [
  "benchmarks/davinci_harness/fixtures/**",
  ...rustRoots.map((root) => `${root}/**/tests/fixtures/**`),
  // Registered CLI diagnostics depend on authored source positions and golden bytes.
  "tests/fixtures/typechecker/options-api-computed-setters/**",
  "tests/fixtures/typechecker/options-api-writable-computed/**",
  "tests/fixtures/typechecker/slot-outlet-union/**",
  "tests/fixtures/typechecker/pnpm-workspace-routes/**",
  "tests/fixtures/typechecker/unknown-dynamic-component/**",
  // Formatter input/output witnesses must retain their authored bytes.
  "crates/vize_glyph/tests/style_spec/**",
  "docs/content/**/*.md",
  "examples/vite-musea/playwright-report/**",
  "tools/benchmarks/crates/davinci_harness/fixtures/**",
  // Original public Musea inputs and observations retain their authored bytes.
  "tests/tooling/fixtures/musea/static-variant-name/**",
  "tests/tooling/fixtures/musea/variant-binding-collision/**",
  // Original #7999 source/hash custody must survive repository formatting.
  "tools/support/compat/nuxt/fixtures/nuxt-prefetch-manifest/**",
  // The exact #11793 package input is authenticated before the Nuxt 5 consumer runs.
  "tools/support/compat/nuxt/fixtures/nuxt5-runtime-build/package.json",
];

/**
 * Root Vite+ configuration.
 *
 * The root config intentionally stays small: task helpers, package inputs, and
 * the task catalog live under `tools/config/vite-plus/` where they can carry richer
 * documentation and tighter type boundaries. This file should remain the place
 * that wires Vite+, repository lint/format policy, and the assembled task map
 * together.
 */
const config = {
  plugins: [rootBuildTaskPlugin()],
  build: {
    emptyOutDir: true,
    lib: {
      entry: "tests/tooling/support/vp-build-entry.ts",
      fileName: "vp-build",
      formats: ["es"],
    },
    outDir: "target/vp-build",
  },
  fmt: {
    // Lint rules own declaration-specific key quoting; formatting must not
    // remove quotes required for props/emits consistency.
    quoteProps: "preserve",
    ignorePatterns: [
      ...localGeneratedIgnorePatterns,
      // Source-owned SFCs use Vize's native formatter and opinionated lint together.
      // crates/vize/tests/library_source_packages.rs enforces both on the whole tree.
      "npm/lib/**/*.vue",
      "**/__snapshots__/**",
      "**/__snapshot__/**",
      testOutputIgnorePattern,
      "**/__ubugeeei__/**",
      "tests/_fixtures/**",
      editorScenarioFixtureIgnorePattern,
      // These authenticated inputs and captures retain their exact original bytes.
      "crates/vize_canon/src/batch/virtual_project/content_mapper/directive_tests/fixtures/volar-directives.vue",
      "crates/vize_maestro/tests/davinci_ts40_projection_support/fixtures/public-instance-mixed-vue2/successor-11675/receipt.json",
      "tests/fixtures/typechecker/undeclared-instance-globals-10617/source-packets-current-beca9eaf0681-provenance.json",
      "tests/fixtures/typechecker/undeclared-instance-globals-10617/source-packets-current-beca9eaf0681.json",
      "tests/fixtures/typechecker/undeclared-instance-globals-10617/source-packets-current-ccf36f226d00-provenance.json",
      "tests/fixtures/typechecker/undeclared-instance-globals-10617/source-packets-current-ccf36f226d00.json",
      "tests/fixtures/typechecker/undeclared-instance-globals-10617/source-packets-current-517b8abf5651-provenance.json",
      "tests/fixtures/typechecker/undeclared-instance-globals-10617/source-packets-current-517b8abf5651.json",
      // Authenticated upstream originals keep their complete source/fixture bytes.
      // The CSS vendor custody guard verifies them before focused Rust checks.
      "upstream/forks/{lightningcss,parcel_sourcemap}/.cargo_vcs_info.json",
      "upstream/forks/{lightningcss,parcel_sourcemap}/Cargo.toml.orig",
      "upstream/forks/{lightningcss,parcel_sourcemap}/UPSTREAM-Cargo.toml",
      "upstream/forks/lightningcss/rustfmt.toml",
      "upstream/forks/lightningcss/tests/testdata/**",
      ...formatterSensitiveContentIgnorePatterns,
    ],
  },
  lint: {
    ignorePatterns: [
      ...localGeneratedIgnorePatterns,
      "**/__snapshots__/**",
      "**/__snapshot__/**",
      testOutputIgnorePattern,
      "**/__ubugeeei__/**",
      ...vscodeExtensionLintIgnorePatterns,
      "tests/_fixtures/**",
      // Its tsconfig extends `.void/tsconfig.json`, which `void prepare` generates.
      "tools/support/compat/void/fixtures/**",
    ],
    options: {
      typeAware: true,
    },
    // House source style (docs/project/source-style.md §3): only rules with no
    // hits today are on; the rest turn on per area after its sweep.
    rules: {
      "eslint/no-warning-comments": ["error", { terms: ["fixme", "xxx", "hack"] }],
    },
    overrides: [
      {
        files: floatingPromiseTestPatterns,
        rules: {
          "typescript/no-floating-promises": "off",
        },
      },
    ],
  },
  run: {
    cache: {
      scripts: true,
      tasks: true,
    },
    tasks: taskCatalog,
  },
} satisfies UserConfig;

export default defineConfig(config);
