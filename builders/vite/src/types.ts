import type { UserConfigExport, VueOptions } from "../../../cli/npm/vize/src/types/index.ts";
import type { ExperimentalPluginOptions } from "./experimental-options.ts";
import type { VizeCompatibilityOptions, VizeVueVersion } from "./compatibility-types.ts";
import type { VizeInspectorOptions } from "./inspector-types.ts";
import type {
  VitePluginVueCustomElementOption,
  VitePluginVueScriptOptions,
  VitePluginVueStyleOptions,
  VitePluginVueTemplateOptions,
} from "./plugin-vue-types.ts";
import type { VizeVueFeatures } from "./vue-features.ts";

declare module "vite" {
  interface UserConfig {
    /** Native compiler, lint, format, checker, editor and Musea settings shared with the CLI. */
    vue?: VueOptions;
    /** Legacy native namespace; canonical Vue members take precedence. */
    vize?: UserConfigExport;
  }
}

export type {
  VizeInspectorLintPlanProvider,
  VizeInspectorLintPlanRequest,
  VizeInspectorOptions,
} from "./inspector-types.ts";

export type {
  VizeConfig,
  VueOptions,
  VueOptionsEntry,
  ResolvedVizeConfig,
  LoadConfigOptions,
  ConfigEnv,
  UserConfigExport,
} from "../../../cli/npm/vize/src/types/index.ts";
export type { VizeCompatibilityOptions, VizeVueVersion } from "./compatibility-types.ts";
export type {
  VitePluginVueComponentIdGenerator,
  VitePluginVueCustomElementOption,
  VitePluginVueFilterPattern,
  VitePluginVueScriptOptions,
  VitePluginVueStyleOptions,
  VitePluginVueTemplateCompilerOptions,
  VitePluginVueTemplateOptions,
} from "./plugin-vue-types.ts";
export type {
  CompileSfcFn,
  CompiledModule,
  CustomBlockInfo,
  MacroArtifact,
  NativeCustomBlockInfo,
  NativeStyleBlockInfo,
  SfcCompileOptionsNapi,
  SfcCompileResultNapi,
  StyleBlockInfo,
} from "./sfc-types.ts";

export type {
  CompileJsxFn,
  JsxCompileOptionsNapi,
  JsxCompileResultNapi,
  JsxScopedStyleNapi,
} from "./jsx-types.ts";

export interface VizeOptions extends ExperimentalPluginOptions {
  /**
   * Inline shared Vize config for Vite Plus-first projects.
   * Direct plugin options still take precedence over these values.
   */
  config?: UserConfigExport;

  /** Development inspector integrations exposed through Vite's dev server. */
  inspector?: VizeInspectorOptions;

  /** Vue runtime feature flags compatible with `@vitejs/plugin-vue`. */
  features?: VizeVueFeatures;

  /** `@vitejs/plugin-vue` script option bag accepted for drop-in config parity. */
  script?: VitePluginVueScriptOptions;

  /** `@vitejs/plugin-vue` template option bag. */
  template?: VitePluginVueTemplateOptions;

  /** `@vitejs/plugin-vue` style option bag. */
  style?: VitePluginVueStyleOptions;

  /** Lower-level compiler override accepted for plugin-vue config parity. */
  compiler?: unknown;

  /**
   * Top-level custom-element matcher supported by `@vitejs/plugin-vue`.
   * @default /\.ce\.vue$/
   */
  customElement?: VitePluginVueCustomElementOption;

  /**
   * Vue major version for the host project.
   *
   * Legacy Vue projects must keep their existing compiler plugin/loader in
   * charge of SFC compilation. Set this to `0.11`, `1`, `2`, or `"legacy"` to
   * make Vize a non-invasive compatibility plugin that does not intercept
   * `.vue` requests or inject Vue 3 bundler defines.
   *
   * @default 3
   */
  vueVersion?: VizeVueVersion;

  /**
   * Opt-in compatibility features for unsupported host/runtime combinations.
   */
  compatibility?: VizeCompatibilityOptions;

  /**
   * Compilation output mode. Use "function" for CDN/global Vue evaluation.
   * @default "module"
   */
  mode?: "module" | "function";

  /**
   * Module name for runtime imports.
   * @default "vue"
   */
  runtimeModuleName?: string;

  /**
   * Global variable name for function/standalone output.
   * @default "Vue"
   */
  runtimeGlobalName?: string;

  /**
   * Override the public base used for dev-time asset URLs such as /@fs paths.
   * Useful for frameworks like Nuxt that serve Vite from a subpath (e.g. /_nuxt/).
   */
  devUrlBase?: string;

  /**
   * Files to include in compilation
   * @default /\.vue$/
   */
  include?: string | RegExp | (string | RegExp)[];

  /**
   * Files to exclude from compilation
   * @default /node_modules/
   */
  exclude?: string | RegExp | (string | RegExp)[];

  /**
   * Force production mode
   * @default auto-detected from Vite config
   */
  isProduction?: boolean;

  ssr?: boolean;

  /**
   * Enable source map generation.
   * @default development on; production off unless Vite's `build.sourcemap` is set
   */
  sourceMap?: boolean;

  /**
   * Map render code back to the `<template>` as well as the script, so stack
   * frames, breakpoints and coverage in template expressions resolve to the
   * `.vue` file. Applies when a source map is generated.
   *
   * Off by default for now: a mapped compile then builds the template map in
   * a second template lane, which costs dev compiles (see the source map
   * guide). It becomes the default once the native emitter records its own
   * links.
   * @default false
   */
  templateSourceMap?: boolean;

  /**
   * Enable Vapor mode compilation
   * @default false
   */
  vapor?: boolean;

  /** Override automatic Vue version detection for aliased Vapor runtimes.
   * Use true for the indexed createIf protocol in Vue 3.6.0-rc.20 and later.
   */
  vaporIndexedIf?: boolean;

  /** Extract Nuxt page metadata; the Nuxt integration enables this explicitly. */
  nuxtPageMeta?: boolean;
  /** Fallback tsconfig for imported macro types when no user project owns the file. */
  typeResolutionFallbackTsconfig?: string;

  /**
   * Default output mode for `.jsx`/`.tsx` components without a `"use vue:*"`
   * directive. Distinct from `vapor` (which targets `.vue` SFCs): a project can
   * keep SFCs on VDOM while defaulting JSX to Vapor, or vice versa. A
   * per-component `"use vue:vapor"` / `"use vue:vdom"` directive overrides it.
   * @default "vdom"
   */
  jsxMode?: "vdom" | "vapor";

  /**
   * JSX semantics for projects migrating from `@vue/babel-plugin-jsx`.
   * `"native"` keeps Vize's defaults; `"babel"` opts into Babel-compatible
   * behavior. Babel compatibility is only defined for VDOM output.
   * @default "native"
   */
  jsxCompat?: "native" | "babel";

  /**
   * Treat lowercase non-HTML tags as custom renderer elements instead of Vue components.
   * Useful for TresJS and other custom renderers.
   * @default false
   */
  customRenderer?: boolean;

  /**
   * Tag patterns that compile as custom elements instead of Vue components.
   * Supports exact tags and `*` wildcards, e.g. `["Tres*", "primitive"]`.
   */
  customElements?: string[];

  /**
   * Template syntax compatibility mode.
   * @default "standard"
   */
  templateSyntax?: "standard" | "strict" | "quirks";

  /** Vue whitespace strategy, or Vize's narrow Vue 2 line-break migration mode. @default "condense" */
  whitespace?: "condense" | "preserve" | "vue2-line-breaks" | "vue2-preserve";

  /** Root directory to scan for .vue files; defaults to Vite's root. */
  root?: string;
  /** Framework manifest root; registers relative IDs, including external SFCs. */
  ssrModuleIdRoot?: string;

  /**
   * Opt-in startup pre-compilation: glob patterns of .vue files to compile at
   * build start, in every environment, before anything requests them.
   *
   * Unset (or empty) by default. Each environment then compiles the files its
   * module graph imports, in native batches, and nothing else.
   */
  scanPatterns?: string[];

  /**
   * Maximum number of Vue files to compile in a single native batch, both when
   * the module graph requests them and during startup pre-compilation. Lower
   * values reduce peak V8 heap usage in large apps.
   * @default 128
   */
  precompileBatchSize?: number;

  /**
   * Glob patterns to ignore during pre-compilation. Defaults exclude common
   * dependency and build-output directories at the project root and at any
   * workspace package depth.
   */
  ignorePatterns?: string[];

  /**
   * Config file search mode
   * - 'root': Search only in the project root directory
   * - 'auto': Search from cwd upward until finding a config file
   * - false: Disable config file loading
   * @default 'root'
   */
  configMode?: "root" | "auto" | false;

  /**
   * Custom config file path (overrides automatic search)
   */
  configFile?: string;

  /**
   * Handle .vue files in node_modules (on-demand compilation).
   * When true, vize will compile .vue files from node_modules that other plugins
   * (like vite-plugin-vue-inspector) may import directly.
   * Set to false if another Vue plugin (e.g. Nuxt) handles node_modules .vue files.
   * @default true
   */
  handleNodeModulesVue?: boolean;

  /**
   * Enable debug logging
   * @default false
   */
  debug?: boolean;
}

export type {
  BatchCompileOptionsNapi,
  BatchCompileResultWithFiles,
  BatchFileInput,
  BatchFileResult,
  CompileSfcBatchWithResultsFn,
} from "./batch-types.ts";
