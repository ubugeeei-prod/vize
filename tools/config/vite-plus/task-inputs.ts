import type { PackagePath, TaskInput } from "./task-helpers.ts";
import { sourceLibraryPaths } from "../../support/lib/packages.ts";
import { rustRoots } from "../../support/repository-layout.ts";

/** Every file below a folder that holds Rust packages. */
const rustSources = rustRoots.map((root) => `${root}/**`);

/**
 * Packages whose TypeScript, Vite, or package-level checks are part of the root
 * workspace quality gate.
 *
 * The list intentionally includes runnable examples and the playground because
 * those surfaces catch integration drift that package-local unit tests cannot
 * see. Each path is a typed package-relative literal, which keeps task filters
 * predictable and prevents accidental shell fragments from entering task
 * commands.
 */
export const checkedPackages = [
  ...sourceLibraryPaths,
  "./npm/cli",
  "./npm/create-fresco",
  "./npm/builder/vite",
  "./npm/linter/oxlint",
  "./npm/builder/vite-musea",
  "./npm/builder/unplugin",
  "./npm/builder/rspack",
  "./npm/framework/nuxt-lint-config",
  "./npm/framework/nuxt",
  "./npm/framework/musea-nuxt",
  "./npm/mcp-musea",
  "./npm/fresco",
  "./npm/compose/core",
  "./npm/compose/data",
  "./npm/compose/router",
  "./npm/compose/state",
  "./npm/ui",
  "./npm/builder/vite/example",
  "./npm/builder/rspack/example",
  "./npm/builder/unplugin/example",
  "./examples/vite-musea",
  "./examples/oxlint-vize",
  "./examples/jsx-tsx",
  "./playground",
] satisfies PackagePath[];

/**
 * Packages that need their own direct package-manager scripts instead of a
 * filtered Vite+ run.
 */
export const directCheckPackages = [
  "./examples/vite-musea",
  "./playground",
] satisfies PackagePath[];

export const nativeBuiltCheckPackages = ["./npm/ui"] satisfies PackagePath[];

const directCheckPackageSet = new Set<PackagePath>(directCheckPackages);
const nativeBuiltCheckPackageSet = new Set<PackagePath>(nativeBuiltCheckPackages);

export const checkedPackagesViaVpRun = checkedPackages.filter(
  (pkg) => !directCheckPackageSet.has(pkg),
);

export const checkedPackagesBeforeNativeBuild = checkedPackagesViaVpRun.filter(
  (pkg) => !nativeBuiltCheckPackageSet.has(pkg),
);

export const packedPackages = [
  ...sourceLibraryPaths,
  "./npm/cli",
  "./npm/create-fresco",
  "./npm/builder/vite",
  "./npm/linter/oxlint",
  "./npm/builder/vite-musea",
  "./npm/builder/unplugin",
  "./npm/builder/rspack",
  "./npm/framework/nuxt-lint-config",
  "./npm/framework/nuxt",
  "./npm/framework/musea-nuxt",
  "./npm/mcp-musea",
  "./npm/fresco",
  "./npm/compose/core",
  "./npm/compose/data",
  "./npm/compose/router",
  "./npm/compose/state",
  "./npm/ui",
] satisfies PackagePath[];

export const testedPackages = [
  ...sourceLibraryPaths,
  "./npm/cli",
  "./npm/create-fresco",
  "./npm/builder/vite",
  "./npm/linter/oxlint",
  "./npm/builder/vite-musea",
  "./npm/builder/unplugin",
  "./npm/builder/rspack",
  "./npm/builder/unplugin/example",
  "./npm/framework/nuxt-lint-config",
  "./npm/framework/nuxt",
  "./npm/framework/musea-nuxt",
  "./npm/mcp-musea",
  "./npm/fresco",
  "./npm/compose/core",
  "./npm/compose/data",
  "./npm/compose/router",
  "./npm/compose/state",
  "./npm/ui",
] satisfies PackagePath[];

export const floatingPromiseTestPatterns = ["tests/**/*.ts"];

const taskConfigInputs = [
  "vite.config.ts",
  "tools/config/vite-plus/**",
  "tools/support/lib/packages.ts",
  "tools/support/repository-layout.ts",
];
const toolingInputs = [
  "package.json",
  ...taskConfigInputs,
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  ".github/**",
  ".cargo/**",
  "Cargo.toml",
  "Cargo.lock",
  "rust-toolchain.toml",
  // The root TypeScript solution, nextest and ignore rules configure tooling too.
  "tsconfig.json",
  ".config/**",
  ".gitignore",
  ...rustSources,
  "tools/**",
  "tests/**",
  "npm/**",
  "editors/**",
  "docs/**",
  "examples/**",
  "playground/**",
  "README.md",
] satisfies TaskInput;

/**
 * Workspace crates that `vize check` reaches: the crates its command sources
 * use and their normal/build dependency closure, optional ones included. A
 * guard test recomputes it from the Cargo manifests, so a new dependency must
 * be listed here.
 */
export const canonCheckCrates = [
  "crates/vize_armature",
  "crates/vize_atelier_core",
  "crates/vize_atelier_dom",
  "crates/vize_atelier_jsx",
  "crates/vize_atelier_sfc",
  "crates/vize_atelier_ssr",
  "crates/vize_atelier_vapor",
  "crates/vize_canon",
  "crates/vize_carton",
  "crates/vize_croquis",
  "crates/vize_croquis_cf",
  "crates/vize_curator",
  "crates/vize_fresco",
  "crates/vize_relief",
  "davinci/vize_l0",
  "davinci/vize_l0_derive",
  "davinci/vize_l1",
  "davinci/vize_l1_to_l2",
  "davinci/vize_l2",
  "davinci/vize_l2_to_l3",
  "davinci/vize_l3",
  "davinci/vize_l4",
  "upstream/forks/lightningcss",
  "upstream/forks/oxc_parser",
  "upstream/forks/parcel_sourcemap",
] as const;

// What a source-built `vize check` run depends on: the CLI crate, every crate
// the check command reaches, the Rust build inputs and the type-checker
// packages the checked projects resolve.
const canonCheckInputs = [
  ".cargo/**",
  "Cargo.toml",
  "Cargo.lock",
  "rust-toolchain.toml",
  "crates/vize/Cargo.toml",
  "crates/vize/build.rs",
  "crates/vize/src/**",
  ...canonCheckCrates.map((directory) => `${directory}/**`),
  "tests/package.json",
  "tools/support/compat/github/source-cli*",
] satisfies TaskInput;

/**
 * Cache inputs for the root task catalog.
 *
 * These groups are deliberately broad enough to protect correctness across the
 * monorepo, but still narrower than "everything" so repeated CI and local runs
 * avoid unnecessary rebuilds. The Vite+ task modules are included explicitly
 * because changing orchestration should invalidate cached task results just as
 * surely as changing package source code.
 */
export const cacheInputs = {
  workspace: ["package.json", ...taskConfigInputs, "pnpm-lock.yaml"],
  jsChecks: [
    "package.json",
    ...taskConfigInputs,
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "npm/**/package.json",
    "npm/**/vite.config.ts",
    "npm/**/rspack.config.ts",
    "npm/**/src/**",
    "npm/builder/unplugin/example/build/**",
    "npm/builder/unplugin/example/test/**",
    "examples/**/package.json",
    "examples/**/vite.config.ts",
    "examples/**/playwright.config.ts",
    "examples/**/src/**",
    "playground/package.json",
    "playground/vite*.ts",
    "playground/playwright.config.ts",
    "playground/src/**",
    "playground/e2e/**",
  ],
  tooling: toolingInputs,
  // Strict project gates spawn the checker instead of importing every file in
  // the root solution. Include source/config inputs even when they are deleted.
  toolingTypeScriptProjects: [
    "tsconfig.json",
    "vite.config.ts",
    "{tools,tests,npm,docs,.github}/**/*.{ts,mts,cts,js,mjs,cjs,json}",
    "examples/oxlint-vize/check-configs.ts",
  ],
  // These two original product observers consume source-built CLI/NAPI,
  // owned fixtures and runtime packages. Plan docs remain compile-time inputs;
  // release prose and decision records are not read by their producers.
  toolingProductObservers: [
    "tests/_fixtures/differential/compiler/unicode-script-line-comments-11798/**",
    ...toolingInputs.filter((input) => input !== "docs/**"),
    "docs/davinci/plan/**",
  ],
  // Real published Router corpus; the runtime oracle consumes the exact source
  // CLI and the provider helper verifies the complete frozen project first.
  toolingExperimentalRouter: [
    ".github/**",
    ...canonCheckInputs,
    "tests/fixtures/typechecker/experimental-router-5.4/**",
  ],
  // Canon contracts and the upstream authored-error oracle that run the
  // source-built `vize check` (tooling-test-scopes.ts).
  toolingCanonCheckOracle: canonCheckInputs,
  // The pinned editor sessions run the source-built language server, which links
  // the checker, linter, formatter and compilers. Any product source can change
  // a response, so no crate list is kept here.
  toolingLanguageServerSessions: [
    ...canonCheckInputs,
    "crates/*/{Cargo.toml,build.rs}",
    "crates/*/src/**",
  ],
  toolingPlans: ["docs/**", "tests/tooling/**"],
  toolingLedgers: ["docs/**", "tests/**", "tools/support/compat/fixtures/**"],
  toolingFixtureUnits: ["tools/support/compat/fixtures/**", "tests/_fixtures/**", "npm/**"],
  // Rust corpus subprocesses compile workspace dependencies and consume the
  // hydrated shards/harness. Plan docs include compile-time threshold inputs.
  toolingRustCorpus: [
    ".cargo/**",
    ".github/**",
    "Cargo.toml",
    "Cargo.lock",
    "rust-toolchain.toml",
    ...rustSources,
    "tests/_fixtures/**",
    "tests/fixtures/**",
    "tools/benchmarks/**",
    "docs/davinci/plan/**",
    "npm/**",
  ],
  // This command builds the Moon module only; it does not execute its tools.
  // Standalone rust-script dependencies are in the script header, not crates/.
  toolingBenchCompare: [
    ".cargo/**",
    ".github/**",
    "Cargo.toml",
    "Cargo.lock",
    "rust-toolchain.toml",
    "tools/commands/davinci/bench-compare.rs",
    "tools/support/**",
    "tests/_fixtures/davinci-bench-compare/**",
  ],
  // Release contracts exercise standalone scripts and synthetic packages.
  // The fresh-install smoke also copies the content-mapper fixture project.
  toolingReleaseContracts: [
    ".github/**",
    ".cargo/**",
    "Cargo.toml",
    "Cargo.lock",
    "rust-toolchain.toml",
    "tools/**",
    "tests/**",
    "npm/**",
    "editors/**",
    "docs/**",
    "examples/**",
    "README.md",
    "crates/vize/tests/fixtures/content_mapper_project/**",
  ],
  // Release contracts without product execution (tooling-test-scopes.ts), audited
  // 2026-11-19: release-owned scripts, fixtures, workflows and manifests.
  // Their import closures and literally named paths still select them too.
  toolingReleaseSurfaces: [
    "package.json",
    ...taskConfigInputs,
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    ".github/**",
    ".cargo/**",
    "Cargo.toml",
    "Cargo.lock",
    "rust-toolchain.toml",
    ...rustRoots.map((root) => `${root}/*/Cargo.toml`),
    "npm/**/package.json",
    "editors/**/package.json",
    "tools/support/release/**",
    "tools/commands/release/**",
    // The shared entrypoint runtime of the release commands these tests spawn
    // by path; a spawned command's imports never enter the test's closure.
    "tools/support/command-runtime.ts",
    "tools/support/command-invocation.ts",
    "tests/tooling/release/**",
    "tests/_fixtures/release/**",
    "docs/release/**",
  ],
  rust: [
    "package.json",
    ...taskConfigInputs,
    "Cargo.toml",
    "Cargo.lock",
    ...rustSources,
    "tests/**",
    "tools/**",
  ],
  e2e: [
    "package.json",
    ...taskConfigInputs,
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "tests/package.json",
    "tests/app/**",
    "tests/_helpers/**",
    "tests/_fixtures/**",
    "tests/snapshots/**",
    "npm/cli*/**",
    "npm/builder/vite/**",
    "npm/framework/nuxt/**",
    "npm/framework/nuxt-lint-config/**",
    "npm/builder/vite-musea/**",
    "npm/framework/musea-nuxt/**",
  ],
} satisfies Record<string, TaskInput>;
