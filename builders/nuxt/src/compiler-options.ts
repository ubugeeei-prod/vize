import type { VizeOptions } from "@vizejs/vite-plugin";

export type VizeNuxtPattern = string | RegExp;
export type VizeNuxtVueVersion = 0.11 | 1 | 2 | "2.7" | 3 | 4 | "legacy";

export interface VizeNuxtCompilerCompatibilityOptions {
  vueVersion?: VizeNuxtVueVersion;
  hostCompiler?: boolean;
  scriptSetupInStandalone?: boolean;
  optionsApiVapor?: boolean;
  nuxtVersion?: 2 | 3 | 4 | 5;
  webpackVersion?: 4 | 5;
}

export interface VizeNuxtInspectorLintPlanRequest {
  files: string[];
  fresh: boolean;
}

export interface VizeNuxtInspectorOptions {
  lintPlan?: (request: VizeNuxtInspectorLintPlanRequest) => unknown;
}

/**
 * Nuxt-facing mirror of the public `@vizejs/vite-plugin` options.
 *
 * Keeping this shape local lets the Nuxt module expose compiler configuration
 * while inline native policies reuse the sibling package's public config type.
 */
export interface VizeNuxtCompilerOptions {
  /**
   * Vue major version for the host project.
   *
   * Legacy Vue projects keep the host Vue compiler in charge. When set to
   * `0.11`, `1`, `2`, `"2.7"`, or `"legacy"`, the underlying Vite plugin runs in
   * compatibility mode and does not intercept `.vue` files.
   */
  vueVersion?: VizeNuxtVueVersion;
  /**
   * Opt-in compatibility features shared with `@vizejs/vite-plugin`.
   */
  compatibility?: VizeNuxtCompilerCompatibilityOptions;
  /** Emit function-body output for CDN/global Vue evaluation. */
  mode?: "module" | "function";
  /** Module name for runtime imports. */
  runtimeModuleName?: string;
  /** Global variable name for standalone/function mode. */
  runtimeGlobalName?: string;
  /** Development inspector integrations forwarded to the Vite plugin. */
  inspector?: VizeNuxtInspectorOptions;
  /** Override the public base used for dev-time asset URLs. */
  devUrlBase?: string;
  /** Files to include in compilation. */
  include?: VizeNuxtPattern | VizeNuxtPattern[];
  /** Files to exclude from compilation. */
  exclude?: VizeNuxtPattern | VizeNuxtPattern[];
  /** Force production mode. */
  isProduction?: boolean;
  /** Enable SSR mode. */
  ssr?: boolean;
  /** Enable source map generation. */
  sourceMap?: boolean;
  /** Enable Vapor mode compilation. */
  vapor?: boolean;
  /**
   * Default output mode for `.jsx`/`.tsx` components without a `"use vue:*"`
   * directive (forwarded to the underlying Vize plugin). @default "vdom"
   */
  jsxMode?: "vdom" | "vapor";
  /** JSX semantics; `"babel"` opts into @vue/babel-plugin-jsx compatibility. */
  jsxCompat?: "native" | "babel";
  /** Treat lowercase non-HTML tags as custom renderer elements. */
  customRenderer?: boolean;
  /** Tag patterns that compile as custom elements instead of Vue components. */
  customElements?: string[];
  /** Template syntax compatibility mode. */
  templateSyntax?: "standard" | "strict" | "quirks";
  /** Vue template whitespace strategy, or Vize's opt-in Vue 2 line-break migration mode. */
  whitespace?: "condense" | "preserve" | "vue2-line-breaks" | "vue2-preserve";
  /** `@vitejs/plugin-vue`-compatible template options, such as `compilerOptions.comments`. */
  template?: VizeOptions["template"];
  /** Root directory to scan for .vue files. */
  root?: string;
  /** Opt-in startup pre-compilation globs. Unset, each pass compiles what its module graph imports. */
  scanPatterns?: string[];
  /** Maximum number of Vue files to compile in a single native batch. @default 128 */
  precompileBatchSize?: number;
  /** Glob patterns to ignore during pre-compilation. */
  ignorePatterns?: string[];
  /** Explicit native policy for specialized compiler scopes; shared project settings use vite.config.vue. */
  config?: VizeOptions["config"];
  /** Config file search mode. */
  configMode?: "root" | "auto" | false;
  /** Custom config file path. */
  configFile?: string;
  /**
   * Handle .vue files in node_modules during on-demand compilation.
   * @default true
   */
  handleNodeModulesVue?: boolean;
  /** Enable debug logging. */
  debug?: boolean;
}
