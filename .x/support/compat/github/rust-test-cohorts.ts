import { workspaceGraph } from "./plan-affected-rust.ts";
import type { CargoMetadata } from "./plan-affected-rust.ts";

export const RUST_TEST_COHORT_IDS = [
  "compiler",
  "sfc-compiler",
  "vapor-compiler",
  "typechecker",
  "language-server",
  "language-server-cli",
  "lint-and-format",
  "cli-and-integrations",
] as const;
export type RustTestCohortId = (typeof RUST_TEST_COHORT_IDS)[number];

type Definition = {
  name: string;
  packages: readonly string[];
  cliPrefixes?: readonly string[];
};

// Every workspace package has one owner. The CLI's integration test modules follow
// their product feature; its remaining tests belong to CLI and integrations.
// The SFC and Vapor compilers' runtime traces (about 1,000 and 700 test-seconds)
// and the CLI LSP tests (about 1,600) are split so no cohort runs much over a minute.
const definitions: Record<RustTestCohortId, Definition> = {
  compiler: {
    name: "Compiler",
    packages: [
      "vize_shared_lib",
      "vize_shared_lib_derive",
      "vize_ir_l1",
      "vize_ir_l2",
      "vize_ir_l3",
      "vize_ir_l4",
      "vize_ir_l1_to_l2",
      "vize_ir_l2_to_l3",
      "vize_parser",
      "vize_ast",
      "vize_carton",
      "vize_corsa",
      "vize_i18n",
      "vize_semantic",
      "vize_atelier_core",
      "vize_compiler_vdom",
      "vize_compiler_jsx",
      "vize_compiler_ssr",
      "vize_oxc_parser",
      "vize_lightningcss",
      "vize_parcel_sourcemap",
      "vize_incremental",
      "poc-moonbit",
      "poc-coffeescript",
      "poc-astro",
      "poc-angular",
      "poc-support",
      "poc-python",
      "poc-solid",
      "poc-svelte",
    ],
  },
  "sfc-compiler": { name: "SFC compiler", packages: ["vize_compiler_sfc"] },
  "vapor-compiler": { name: "Vapor compiler", packages: ["vize_compiler_vapor"] },
  typechecker: {
    name: "Type checker",
    packages: [
      "vize_content_mapper_server",
      "vize_content_mapper_typechecker",
      "vize_typechecker",
      "vize_typechecker_client",
      "vize_typechecker_cli",
      "vize_typechecker_config",
      "vize_typechecker_generator",
      "vize_typechecker_input",
      "vize_typechecker_projector",
      "vize_typechecker_resolver",
      "vize_typechecker_session",
      "vize_semantic_project",
    ],
    cliPrefixes: ["check_", "typecheck_"],
  },
  "language-server": {
    name: "Language server",
    packages: ["vize_language_server"],
    cliPrefixes: ["lsp_[a-m]"],
  },
  "language-server-cli": {
    name: "Language server CLI",
    packages: [],
    cliPrefixes: ["lsp_[n-z]"],
  },
  "lint-and-format": {
    name: "Lint and format",
    packages: [
      "vize_formatter_cli",
      "vize_linter_cli",
      "vize_linter",
      "vize_linter_builtin_rules",
      "vize_linter_rule",
      "vize_formatter",
      "vize_oxc_formatter",
      "vize_oxc_formatter_core",
      "oxlint_html_renderer186",
    ],
    cliPrefixes: ["lint_", "fmt_", "format_"],
  },
  "cli-and-integrations": {
    name: "CLI and integrations",
    packages: [
      "vize",
      "vize_cli_shared",
      "vize_compiler_cli",
      "vize_ffi",
      "vize_tui",
      "vize_gallery",
      "vize_doctor",
      "vize_inspector",
      "davinci_harness",
      "davinci_test_support",
      "vize_benchmarks",
      "vize_test_runner",
      "vize_parcel_transformer",
    ],
  },
};

const cliPrefixes = Object.values(definitions).flatMap(
  (definition) => definition.cliPrefixes ?? [],
);
// The CLI links its integration tests as one binary; each former test file is
// a module whose name keeps its feature prefix.
const cliTests = (prefixes: readonly string[]) =>
  `(binary(=integration) & test(/^(${prefixes.join("|")})/))`;

export const RUST_TEST_COHORTS = RUST_TEST_COHORT_IDS.map((id) => {
  const { name, packages, cliPrefixes: prefixes } = definitions[id];
  const filters = packages.filter((pkg) => pkg !== "vize").map((pkg) => `package(=${pkg})`);
  if (prefixes) filters.push(`(package(=vize) & ${cliTests(prefixes)})`);
  if (packages.includes("vize")) {
    // A complement, rather than an enumerated module list, also covers every
    // future CLI test that does not match a feature prefix.
    filters.push(`(package(=vize) & not ${cliTests(cliPrefixes)})`);
  }
  return { id, name, packages, filter: filters.join(" | ") };
});

export function isRustTestCohort(value: unknown): value is RustTestCohortId {
  return RUST_TEST_COHORT_IDS.some((id) => id === value);
}

export function rustTestMatrix(metadata: CargoMetadata, selectedPackages: readonly string[]) {
  const workspace = new Set(workspaceGraph(metadata).names);
  for (const pkg of workspace) {
    if (RUST_TEST_COHORTS.filter((cohort) => cohort.packages.includes(pkg)).length !== 1) {
      throw new Error(`workspace package must have exactly one Rust test cohort: ${pkg}`);
    }
  }
  const selected = new Set(selectedPackages);
  if (!selected.size) throw new Error("Rust test cohorts require at least one selected package");
  for (const pkg of selected) {
    if (!workspace.has(pkg))
      throw new Error(`selected Rust package is outside the workspace: ${pkg}`);
  }
  return {
    include: RUST_TEST_COHORTS.filter(
      (cohort) =>
        cohort.packages.some((pkg) => selected.has(pkg)) ||
        (selected.has("vize") && definitions[cohort.id].cliPrefixes),
    ).map(({ id: cohort, name, filter }) => ({ cohort, name, filter })),
  };
}
