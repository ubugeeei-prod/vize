/**
 * Product areas of test cases, decided by the repository path that owns each case:
 * a crate or package directory, or a test file's directory. Listed in report order.
 */
export const TEST_AREAS: ReadonlyArray<{
  readonly area: string;
  readonly paths: readonly string[];
}> = [
  {
    area: "Compiler",
    paths: [
      "compiler/template/parser",
      "compiler/template/ast",
      "shared/carton",
      "shared/corsa",
      "shared/i18n/core",
      "semantic/core",
      "compiler/legacy/atelier_core",
      "compiler/template/vdom",
      "compiler/jsx",
      "compiler/entry/cli",
      "compiler/sfc",
      "shared/incremental",
      "next",
      "shared/lib",
      "shared/lib_derive",
      ".x/upstream/forks/oxc_parser",
      ".x/upstream/forks/lightningcss",
      ".x/upstream/forks/parcel_sourcemap",
    ],
  },
  { area: "Vapor", paths: ["compiler/template/vapor"] },
  { area: "SSR", paths: ["compiler/template/ssr"] },
  {
    area: "Type checker",
    paths: [
      "content_mapper/server",
      "content_mapper/typechecker",
      "typechecker/client",
      "typechecker/entry/cli",
      "typechecker/config",
      "typechecker/generator",
      "typechecker/input",
      "typechecker/projector",
      "typechecker/resolver",
      "typechecker/session",
      "typechecker/core",
      "semantic/project",
    ],
  },
  {
    area: "Linter",
    paths: [
      "linter/entry/cli",
      "linter/builtin_rules",
      "linter/core",
      "linter/rule",
      ".x/upstream/forks/oxlint_html_renderer186",
      "linter/adapters/oxlint",
    ],
  },
  {
    area: "Formatter",
    paths: [
      "formatter/entry/cli",
      "formatter/core",
      ".x/upstream/forks/oxc_formatter",
      ".x/upstream/forks/oxc_formatter_core",
    ],
  },
  { area: "LSP", paths: ["language_tools/server", "language_tools/editors"] },
  {
    area: "CLI",
    paths: ["cli/shared", "cli/vize", "inspector/doctor", "inspector/core", "cli/npm/vize"],
  },
  {
    area: "Builders and plugins",
    paths: ["ffi/core", "builders", "ffi/node", "ffi/wasm"],
  },
  {
    area: "Musea",
    paths: [
      "gallery/core",
      "gallery/mcp",
      "gallery/adapters/nuxt",
      "gallery/adapters/vite-plugin",
      "gallery/adapters/vscode-art",
    ],
  },
  { area: "Fresco", paths: ["tui/core", "tui/fresco", "tui/native"] },
  { area: "UI", paths: ["ui/core", "compose", "ui/lib"] },
  { area: "Playground", paths: ["playground"] },
  { area: "Examples", paths: ["examples"] },
  { area: "Docs", paths: ["docs"] },
  {
    area: "Tooling",
    paths: ["tests/tooling", "tests/davinci_test_support", "tests/vize_test_runner", ".x"],
  },
];

// The CLI links its integration tests as one binary; each module keeps the
// prefix of the product it exercises (see rust-test-cohorts.ts).
const CLI_INTEGRATION: ReadonlyArray<readonly [string, RegExp]> = [
  ["Type checker", /^vize::integration (?:check|typecheck)_/],
  ["LSP", /^vize::integration lsp_/],
  ["Linter", /^vize::integration lint_/],
  ["Formatter", /^vize::integration (?:fmt|format)_/],
];

function owns(owner: string, path: string): boolean {
  return path === owner || path.startsWith(`${owner}/`);
}

/** The area of one case; a path no area owns is reported under its own name. */
export function areaFor(path: string, name: string): string {
  if (path === "cli/vize") {
    const feature = CLI_INTEGRATION.find(([, pattern]) => pattern.test(name));
    if (feature) return feature[0];
  }
  // The tools folder also holds forks that belong to a product: the closest owner wins.
  const [closest] = TEST_AREAS.flatMap(({ area, paths }) =>
    paths.filter((owner) => owns(owner, path)).map((owner) => ({ area, owner })),
  ).sort((left, right) => right.owner.length - left.owner.length);
  return closest?.area ?? `Other (${path.split("/").slice(0, 2).join("/")})`;
}

export function areaRank(area: string): number {
  const index = TEST_AREAS.findIndex((entry) => entry.area === area);
  return index === -1 ? TEST_AREAS.length : index;
}
