import type { PackagePath, TaskInput } from "./task-helpers.ts";
import { sourceLibraryPaths } from "../../support/lib/packages.ts";
import { javascriptRoots, rustRoots } from "../../support/repository-layout.ts";

/** Every file below a folder that holds Rust packages. */
const rustSources = rustRoots.map((root) => `${root}/**`);

/** Every file below a folder that holds published JavaScript packages. */
const javascriptSources = javascriptRoots.map((root) => `${root}/**`);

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
  "./cli/npm/vize",
  "./tui/create",
  "./builders/vite",
  "./linter/adapters/oxlint",
  "./gallery/adapters/vite-plugin",
  "./builders/unplugin",
  "./builders/rspack",
  "./linter/adapters/nuxt-lint-config",
  "./builders/nuxt",
  "./gallery/adapters/nuxt",
  "./gallery/mcp",
  "./tui/fresco",
  "./compose/core",
  "./compose/data",
  "./compose/router",
  "./compose/state",
  "./ui/core",
  "./builders/vite/example",
  "./builders/rspack/example",
  "./builders/unplugin/example",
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

export const nativeBuiltCheckPackages = ["./ui/core"] satisfies PackagePath[];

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
  "./cli/npm/vize",
  "./tui/create",
  "./builders/vite",
  "./linter/adapters/oxlint",
  "./gallery/adapters/vite-plugin",
  "./builders/unplugin",
  "./builders/rspack",
  "./linter/adapters/nuxt-lint-config",
  "./builders/nuxt",
  "./gallery/adapters/nuxt",
  "./gallery/mcp",
  "./tui/fresco",
  "./compose/core",
  "./compose/data",
  "./compose/router",
  "./compose/state",
  "./ui/core",
] satisfies PackagePath[];

export const testedPackages = [
  ...sourceLibraryPaths,
  "./cli/npm/vize",
  "./tui/create",
  "./builders/vite",
  "./linter/adapters/oxlint",
  "./gallery/adapters/vite-plugin",
  "./builders/unplugin",
  "./builders/rspack",
  "./builders/unplugin/example",
  "./linter/adapters/nuxt-lint-config",
  "./builders/nuxt",
  "./gallery/adapters/nuxt",
  "./gallery/mcp",
  "./tui/fresco",
  "./compose/core",
  "./compose/data",
  "./compose/router",
  "./compose/state",
  "./ui/core",
] satisfies PackagePath[];

export const floatingPromiseTestPatterns = ["tests/**/*.ts"];

const taskConfigInputs = [
  "vite.config.ts",
  ".x/config/vite-plus/**",
  ".x/support/lib/packages.ts",
  ".x/support/repository-layout.ts",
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
  ".x/**",
  "tests/**",
  ...javascriptSources,
  "language_tools/editors/**",
  "gallery/adapters/vscode-art/**",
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
  ".x/upstream/forks/lightningcss",
  ".x/upstream/forks/oxc_parser",
  ".x/upstream/forks/parcel_sourcemap",
  "cli/shared",
  "compiler/jsx",
  "compiler/legacy/atelier_core",
  "compiler/sfc",
  "compiler/template/ast",
  "compiler/template/parser",
  "compiler/template/ssr",
  "compiler/template/vapor",
  "compiler/template/vdom",
  "inspector/core",
  "next/emitter",
  "next/l1",
  "next/l1_to_l2",
  "next/l2",
  "next/l2_to_l3",
  "next/l3",
  "semantic/core",
  "semantic/project",
  "shared/carton",
  "shared/corsa",
  "shared/i18n/core",
  "shared/lib",
  "shared/lib_derive",
  "tui/core",
  "typechecker/client",
  "typechecker/config",
  "typechecker/core",
  "typechecker/entry/cli",
  "typechecker/generator",
  "typechecker/input",
  "typechecker/projector",
  "typechecker/resolver",
] as const;

// What a source-built `vize check` run depends on: the CLI crate, every crate
// the check command reaches, the Rust build inputs and the type-checker
// packages the checked projects resolve.
const canonCheckInputs = [
  ".cargo/**",
  "Cargo.toml",
  "Cargo.lock",
  "rust-toolchain.toml",
  "cli/vize/Cargo.toml",
  "cli/vize/build.rs",
  "cli/vize/src/**",
  ...canonCheckCrates.map((directory) => `${directory}/**`),
  "tests/package.json",
  ".x/support/compat/github/source-cli*",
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
    ...["package.json", "vite.config.ts", "rspack.config.ts", "src/**"].flatMap((file) =>
      javascriptRoots.map((root) => `${root}/**/${file}`),
    ),
    "builders/unplugin/example/build/**",
    "builders/unplugin/example/test/**",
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
    "{.x,tests,docs,.github}/**/*.{ts,mts,cts,js,mjs,cjs,json}",
    ...javascriptRoots.map((root) => `${root}/**/*.{ts,mts,cts,js,mjs,cjs,json}`),
    "examples/oxlint-vize/check-configs.ts",
  ],
  // These two original product observers consume source-built CLI/NAPI,
  // owned fixtures and runtime packages. Plan docs remain compile-time inputs;
  // release prose and decision records are not read by their producers.
  toolingProductObservers: [
    "tests/_fixtures/differential/compiler/unicode-script-line-comments-11798/**",
    ...toolingInputs.filter((input) => input !== "docs/**"),
    "docs/next/plan/**",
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
    ...rustRoots.map((root) => `${root}/**/{Cargo.toml,build.rs}`),
    ...rustRoots.map((root) => `${root}/**/src/**`),
  ],
  toolingPlans: ["docs/**", "tests/tooling/**"],
  toolingLedgers: ["docs/**", "tests/**", ".x/support/compat/fixtures/**"],
  toolingFixtureUnits: [
    ".x/support/compat/fixtures/**",
    "tests/_fixtures/**",
    ...javascriptSources,
  ],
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
    ".x/benchmarks/**",
    "docs/next/plan/**",
    ...javascriptSources,
  ],
  // This command builds the Moon module only; it does not execute its tools.
  // Standalone rust-script dependencies are in the script header, not a Cargo.toml.
  toolingBenchCompare: [
    ".cargo/**",
    ".github/**",
    "Cargo.toml",
    "Cargo.lock",
    "rust-toolchain.toml",
    ".x/commands/next/bench-compare.rs",
    ".x/support/**",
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
    ".x/**",
    "tests/**",
    ...javascriptSources,
    "language_tools/editors/**",
    "gallery/adapters/vscode-art/**",
    "docs/**",
    "examples/**",
    "README.md",
    "cli/vize/tests/fixtures/content_mapper_project/**",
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
    ...rustRoots.map((root) => `${root}/**/Cargo.toml`),
    ...javascriptRoots.map((root) => `${root}/**/package.json`),
    "language_tools/editors/**/package.json",
    "gallery/adapters/vscode-art/package.json",
    ".x/support/release/**",
    ".x/commands/release/**",
    // The shared entrypoint runtime of the release commands these tests spawn
    // by path; a spawned command's imports never enter the test's closure.
    ".x/support/command-runtime.ts",
    ".x/support/command-invocation.ts",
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
    ".x/**",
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
    "cli/npm/vize*/**",
    "builders/vite/**",
    "builders/nuxt/**",
    "linter/adapters/nuxt-lint-config/**",
    "gallery/adapters/vite-plugin/**",
    "gallery/adapters/nuxt/**",
  ],
} satisfies Record<string, TaskInput>;
