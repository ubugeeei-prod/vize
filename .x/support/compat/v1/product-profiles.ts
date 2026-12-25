export const V1_TOPOLOGIES = [
  "monorepo",
  "project-reference",
  "alias-package-export",
  "unicode-space",
  "crlf",
  "symlink",
] as const;

type Topology = (typeof V1_TOPOLOGIES)[number];
export type Profile = {
  id: string;
  owner: string;
  surface:
    | "compiler"
    | "integration"
    | "linter"
    | "typechecker"
    | "lsp-editor"
    | "formatter"
    | "musea";
  product: string;
  vue: "2.7" | "3.x" | "3.6+-vapor";
  backend: "host-vdom" | "vdom" | "vapor" | "analysis";
  sourceKinds: readonly string[];
  topologies: readonly Topology[];
  requiredQualificationSets: readonly string[];
  evidence: readonly string[];
  condition?: string;
};

const lintSourceKinds = [
  "vue",
  "html",
  "htm",
  "js",
  "mjs",
  "cjs",
  "ts",
  "mts",
  "cts",
  "jsx",
  "tsx",
] as const;
const compiledSourceKinds = ["sfc-js", "sfc-ts", "sfc-jsx", "sfc-tsx", "jsx", "tsx"] as const;
const sfcSourceKinds = ["sfc-js", "sfc-ts"] as const;
const typecheckSourceKinds = ["vue", "ts", "tsx", "d-ts"] as const;
const conditionalTypecheckSourceKinds = ["js-allow-js", "jsx-allow-js-jsx-typecheck"] as const;
const lspSourceKinds = ["vue", "art-vue", "js", "ts", "jsx", "tsx"] as const;
const commonEditorSourceKinds = ["vue", "art-vue"] as const;
const fileTopologies = ["unicode-space", "crlf", "symlink"] as const;
const projectTopologies = [...V1_TOPOLOGIES] as const;

export const MUSEA_VUE3_INTEGRATIONS = ["vite-gallery", "nuxt", "mcp", "vscode-art"] as const;

export const profiles: readonly Profile[] = [
  ...(["2.7", "3.x"] as const).flatMap((vue): Profile[] => [
    {
      id: `glyph-vue${vue}`,
      owner: "formatter/vize_formatter",
      surface: "formatter",
      product: "formatter",
      vue,
      backend: "analysis",
      sourceKinds: ["vue", "art-vue"],
      topologies: fileTopologies,
      requiredQualificationSets: ["native-node-bun", "fresh-package-managers"],
      evidence: [
        "tests/tooling/glyph-vue2-native.test.ts",
        "tests/tooling/glyph-corpus-idempotence.test.ts",
        "tests/tooling/glyph-corpus-parse-preservation.test.ts",
        "tests/tooling/differential-formatter-cli.test.mjs",
      ],
    },
    {
      id: `musea-vue${vue}`,
      owner: "musea/vize_gallery",
      surface: "musea",
      product: "musea",
      vue,
      backend: vue === "2.7" ? "host-vdom" : "vdom",
      sourceKinds: ["art-vue"],
      topologies: projectTopologies,
      requiredQualificationSets: [
        "native-node-bun",
        "fresh-package-managers",
        ...(vue === "3.x" ? ["musea-vue3-integrations"] : []),
      ],
      evidence: [
        "gallery/adapters/vite-plugin/src/art-module.test.ts",
        ".github/workflows/10-musea-browser.yml",
        ...(vue === "3.x"
          ? [
              "gallery/adapters/nuxt/src/packed-runtime.test.ts",
              "gallery/mcp/src/musea.test.ts",
              "tests/tooling/editor-integrations-vscode-art.test.ts",
            ]
          : []),
      ],
    },
  ]),
  {
    id: "compiler-vdom-vue3",
    owner: "compiler/vize_compiler_vdom",
    surface: "compiler",
    product: "native-compiler",
    vue: "3.x",
    backend: "vdom",
    sourceKinds: ["sfc-js", "sfc-ts", "sfc-jsx", "sfc-tsx"],
    topologies: fileTopologies,
    requiredQualificationSets: ["native-node-bun"],
    evidence: [
      ".github/actions/check-vue-parity/action.yml",
      "tests/tooling/differential-compiler.test.mjs",
      "tests/tooling/differential-compiler-api.test.ts",
    ],
  },
  {
    id: "compiler-vapor-vue36",
    owner: "compiler/vize_compiler_vapor",
    surface: "compiler",
    product: "native-compiler",
    vue: "3.6+-vapor",
    backend: "vapor",
    sourceKinds: ["sfc-js", "sfc-ts", "sfc-jsx", "sfc-tsx"],
    topologies: fileTopologies,
    requiredQualificationSets: ["native-node-bun"],
    condition: "Current public tier is experimental; the exact Vue 3.6 baseline is unresolved.",
    evidence: [
      ".github/actions/test-native-vapor/action.yml",
      "tests/tooling/native-vapor-reference.test.mjs",
      "compiler/jsx/tests/vue_jsx_vapor_compat_oracle.rs",
    ],
  },
  {
    id: "vite-host-vdom-vue27",
    owner: "integrations/@vizejs/vite-plugin",
    surface: "integration",
    product: "vite",
    vue: "2.7",
    backend: "host-vdom",
    sourceKinds: sfcSourceKinds,
    topologies: projectTopologies,
    requiredQualificationSets: ["native-node-bun", "fresh-package-managers"],
    condition: "Vize delegates SFC compilation to the installed Vue 2.7 host compiler.",
    evidence: [
      "builders/vite/src/plugin/vue-version.ts",
      "tests/tooling/vue-config-fixture.test.ts",
      ".github/workflows/06-native-smoke.yml",
    ],
  },
  {
    id: "vite-vdom-vue3",
    owner: "integrations/@vizejs/vite-plugin",
    surface: "integration",
    product: "vite",
    vue: "3.x",
    backend: "vdom",
    sourceKinds: compiledSourceKinds,
    topologies: projectTopologies,
    requiredQualificationSets: ["native-node-bun", "fresh-package-managers"],
    evidence: [
      ".github/workflows/06-native-smoke.yml",
      ".github/workflows/08-vite-plus-types.yml",
      "tests/tooling/release/release-smoke-init-fresh.test.ts",
    ],
  },
  {
    id: "vite-vapor-vue36",
    owner: "integrations/@vizejs/vite-plugin",
    surface: "integration",
    product: "vite",
    vue: "3.6+-vapor",
    backend: "vapor",
    sourceKinds: compiledSourceKinds,
    topologies: projectTopologies,
    requiredQualificationSets: ["native-node-bun", "fresh-package-managers"],
    condition: "Current public tier is experimental; the exact Vue 3.6 baseline is unresolved.",
    evidence: [
      ".github/workflows/06-native-smoke.yml",
      "builders/vite/src/markdown-runtime.test.ts",
      "tests/tooling/native-vapor-reference.test.mjs",
    ],
  },
  {
    id: "vite-vdom-vue3-explicit-jsx",
    owner: "integrations/@vizejs/vite-plugin",
    surface: "integration",
    product: "vite",
    vue: "3.x",
    backend: "vdom",
    sourceKinds: ["jsx-explicit-include", "tsx-explicit-include"],
    topologies: projectTopologies,
    requiredQualificationSets: ["native-node-bun", "fresh-package-managers"],
    condition: "Standalone JSX and TSX compilation requires an explicit include match.",
    evidence: [
      "docs/content/guide/jsx.md",
      "builders/vite/src/plugin/load.ts",
      "builders/vite/src/plugin/load-jsx-passthrough.test.ts",
    ],
  },
  {
    id: "vite-vapor-vue36-explicit-jsx",
    owner: "integrations/@vizejs/vite-plugin",
    surface: "integration",
    product: "vite",
    vue: "3.6+-vapor",
    backend: "vapor",
    sourceKinds: ["jsx-explicit-include", "tsx-explicit-include"],
    topologies: projectTopologies,
    requiredQualificationSets: ["native-node-bun", "fresh-package-managers"],
    condition: "Explicit include is required and module-level Vapor parity remains incomplete.",
    evidence: [
      "docs/content/guide/vapor.md",
      "builders/vite/src/plugin/load.ts",
      "tests/tooling/native-vapor-reference.test.mjs",
    ],
  },
  {
    id: "nuxt-host-vdom-vue27",
    owner: "integrations/@vizejs/nuxt",
    surface: "integration",
    product: "nuxt",
    vue: "2.7",
    backend: "host-vdom",
    sourceKinds: sfcSourceKinds,
    topologies: projectTopologies,
    requiredQualificationSets: ["native-node-bun", "fresh-package-managers"],
    condition: "Vize delegates SFC compilation to the installed Vue 2.7 host compiler.",
    evidence: [
      ".github/workflows/08-nuxt2-module.yml",
      ".github/workflows/08-nuxt2-bridge.yml",
      "builders/nuxt/src/compiler-option-bridge.ts",
    ],
  },
  {
    id: "nuxt-vdom-vue3",
    owner: "integrations/@vizejs/nuxt",
    surface: "integration",
    product: "nuxt",
    vue: "3.x",
    backend: "vdom",
    sourceKinds: sfcSourceKinds,
    topologies: projectTopologies,
    requiredQualificationSets: ["native-node-bun", "fresh-package-managers"],
    evidence: [
      ".github/workflows/08-nuxt3-module.yml",
      ".github/workflows/06-native-smoke.yml",
      "tests/tooling/release/release-smoke-init-nuxt.test.ts",
    ],
  },
  {
    id: "nuxt-vapor-vue36",
    owner: "integrations/@vizejs/nuxt",
    surface: "integration",
    product: "nuxt",
    vue: "3.6+-vapor",
    backend: "vapor",
    sourceKinds: sfcSourceKinds,
    topologies: projectTopologies,
    requiredQualificationSets: ["native-node-bun", "fresh-package-managers"],
    condition: "Current public tier is experimental; the exact Vue 3.6 baseline is unresolved.",
    evidence: [
      "builders/nuxt/src/vapor-vue.ts",
      "builders/nuxt/src/vapor-vue.test.ts",
      ".github/workflows/08-nuxt3-module.yml",
    ],
  },
  ...(["2.7", "3.x"] as const).flatMap((vue) => [
    {
      id: `native-linter-vue${vue.replaceAll(".", "")}`,
      owner: "linter/vize_linter",
      surface: "linter" as const,
      product: "native-linter",
      vue,
      backend: "analysis" as const,
      sourceKinds: lintSourceKinds,
      topologies: projectTopologies,
      requiredQualificationSets: ["native-node-bun", "fresh-package-managers"],
      condition:
        "Rule applicability is partitioned; this is not an all-rules by all-languages claim.",
      evidence: [
        ".github/workflows/09-lint-reference-coverage.yml",
        ".github/workflows/real-project-matrix.yml",
        "tests/tooling/differential-linter-api.test.ts",
      ],
    },
    {
      id: `content-mapper-vue${vue.replaceAll(".", "")}`,
      owner: "typechecker/vize_typechecker-content-mapper",
      surface: "typechecker" as const,
      product: "content-mapper",
      vue,
      backend: "analysis" as const,
      sourceKinds: ["vue-content-mapper"],
      topologies: projectTopologies,
      requiredQualificationSets: ["native-node-bun", "fresh-package-managers", "wsl2-node"],
      condition: "Content Mapper consumes .vue files; plain JS and TS are TypeScript host inputs.",
      evidence: [
        ".github/workflows/04-content-mapper-conformance.yml",
        ".github/workflows/04-typecheck-wsl2.yml",
        "tests/tooling/content-mapper-workflow.test.ts",
      ],
    },
    {
      id: `vize-check-vue${vue.replaceAll(".", "")}`,
      owner: "typechecker/vize_typechecker-check",
      surface: "typechecker" as const,
      product: "vize-check",
      vue,
      backend: "analysis" as const,
      sourceKinds: typecheckSourceKinds,
      topologies: projectTopologies,
      requiredQualificationSets: ["native-node-bun", "fresh-package-managers", "wsl2-node"],
      evidence: [
        ".github/workflows/04-typecheck-wsl2.yml",
        "docs/content/guide/type-checking.md",
        "tests/tooling/typecheck-baseline-outside-jsx.test.ts",
      ],
    },
    {
      id: `vize-check-conditional-js-vue${vue.replaceAll(".", "")}`,
      owner: "typechecker/vize_typechecker-check",
      surface: "typechecker" as const,
      product: "vize-check",
      vue,
      backend: "analysis" as const,
      sourceKinds: conditionalTypecheckSourceKinds,
      topologies: projectTopologies,
      requiredQualificationSets: ["native-node-bun", "fresh-package-managers", "wsl2-node"],
      condition: "Plain JS requires allowJs/checkJs; JSX additionally requires jsxTypecheck.",
      evidence: [
        "cli/vize/src/commands/check/tsconfig_inputs/tests/allow_js.rs",
        "docs/content/guide/type-checking.md",
        "tests/tooling/typecheck-baseline-outside-jsx.test.ts",
      ],
    },
    {
      id: `lsp-server-vue${vue.replaceAll(".", "")}`,
      owner: "lsp/vize_language_server",
      surface: "lsp-editor" as const,
      product: "lsp-server",
      vue,
      backend: "analysis" as const,
      sourceKinds: lspSourceKinds,
      topologies: projectTopologies,
      requiredQualificationSets: ["native-node-bun", "wsl2-node"],
      condition: "Core server recognition is broader than the shared shipped-editor surface.",
      evidence: [
        ".github/workflows/05-lsp-baseline.yml",
        ".github/workflows/04-typecheck-wsl2.yml",
        "tests/tooling/lsp-authored-script-diagnostics.test.ts",
      ],
    },
    {
      id: `shipped-editors-vue${vue.replaceAll(".", "")}`,
      owner: "editors/vscode-zed-nvim-vim-helix-emacs",
      surface: "lsp-editor" as const,
      product: "shipped-editors",
      vue,
      backend: "analysis" as const,
      sourceKinds: commonEditorSourceKinds,
      topologies: projectTopologies,
      requiredQualificationSets: ["native-node-bun", "shipped-editors"],
      condition:
        "The common editor surface is .vue/.art.vue and editor scenarios have different depth.",
      evidence: [
        ".github/workflows/05-editor-conformance.yml",
        ".github/workflows/release-zed-host.yml",
        "tests/tooling/editor-conformance.test.ts",
      ],
    },
    {
      id: `vscode-jsx-vue${vue.replaceAll(".", "")}`,
      owner: "language_tools/editors/vscode",
      surface: "lsp-editor" as const,
      product: "vscode-jsx-tsx",
      vue,
      backend: "analysis" as const,
      sourceKinds: ["jsx-jsx-typecheck", "tsx-jsx-typecheck"],
      topologies: projectTopologies,
      requiredQualificationSets: ["native-node-bun", "shipped-editors"],
      condition: "Standalone JSX and TSX editor routing is VS Code-only and requires jsxTypecheck.",
      evidence: [
        "language_tools/editors/vscode/src/extension-core.ts",
        "language_tools/editors/vscode/src/jsx-routing.ts",
        "tests/tooling/vscode-extension-core-behavior.test.ts",
      ],
    },
  ]),
];
