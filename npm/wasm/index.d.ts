/**
 * Vize - WASM bindings
 *
 * This package provides WebAssembly bindings for the Vue compiler implemented in Rust.
 */

import type { FormatOptions, FormatResult, LintOptions, LintResult } from "./lint-format.js";

export type {
  FormatOptions,
  FormatResult,
  LintDiagnostic,
  LintOptions,
  LintPosition,
  LintPreset,
  LintResult,
} from "./lint-format.js";

/** Binding classification accepted by template identifier rewriting. */
export type BindingType =
  | "setup-let"
  | "setup-maybe-ref"
  | "setup-ref"
  | "setup-reactive-const"
  | "setup-const"
  | "props"
  | "props-aliased"
  | "data"
  | "options"
  | "literal-const"
  | "js-global-universal"
  | "js-global-browser"
  | "js-global-node"
  | "js-global-deno"
  | "js-global-bun"
  | "vue-global"
  | "external-module";

export interface BindingMetadata {
  bindings: Record<string, BindingType>;
  propsAliases: Record<string, string>;
  isScriptSetup: boolean;
}

/** Source Map v3 emitted for a directly compiled VDOM template. */
export interface SourceMap {
  version: 3;
  file: string;
  sources: string[];
  sourcesContent: string[];
  names: string[];
  mappings: string;
}

/** Compiler options for template compilation */
export interface CompilerOptions {
  /** Vue template whitespace strategy. */
  whitespace?: "condense" | "preserve" | "vue2-line-breaks" | "vue2-preserve";
  /** Output mode: "module" or "function" */
  mode?: "module" | "function";
  /** Whether to prefix identifiers */
  prefixIdentifiers?: boolean;
  /** Whether to hoist static nodes */
  hoistStatic?: boolean;
  /** Whether to cache event handlers */
  cacheHandlers?: boolean;
  /** Scope ID for scoped CSS */
  scopeId?: string;
  ssr?: boolean;
  /** Whether to generate a source map for direct VDOM template compilation */
  sourceMap?: boolean;
  /** Filename used for source-map identity, SFC parsing, and module IDs */
  filename?: string;
  componentName?: string;
  /** Output mode: "vdom" or "vapor" */
  outputMode?: "vdom" | "vapor";
  isTs?: boolean;
  /** Whether the template targets a custom renderer instead of the DOM. */
  customRenderer?: boolean;
  /** Tag patterns that compile as custom elements instead of Vue components. */
  customElements?: string[];
  /** Template syntax compatibility mode. */
  templateSyntax?: "standard" | "strict" | "quirks";
  /** Enable Vue in-tag comments inside opening tags. */
  experimentalInTagComments?: boolean;
  /** Enable `v-match` / `v-when` patterned template desugaring. */
  experimentalPatternedTemplate?: boolean;
  experimentalSelfComponent?: boolean;
  /** Runtime package imported by generated VDOM modules and SFC client output. */
  runtimeModuleName?: string;
  /** Runtime global read by function-mode VDOM and standalone SFC client output. */
  runtimeGlobalName?: string;
  /** SFC TypeScript output handling. */
  scriptExt?: "preserve" | "downcompile";
  /** Include the same-run, versioned product stage capture in SFC results. */
  captureStages?: boolean;
  /** Script binding information used by direct template compilation. */
  bindingMetadata?: BindingMetadata;
  /** @deprecated Use `templateSyntax: "quirks"`. */
  vueParserQuirks?: boolean;
}

/** Result of template compilation */
export interface CompileResult {
  /** Generated code */
  code: string;
  /** Preamble code (imports) */
  preamble: string;
  /** AST (serialized) */
  ast: object;
  /** Source map, present when `sourceMap` is enabled for VDOM output. */
  map?: SourceMap;
  /** Used helpers */
  helpers: string[];
  /** Template strings for Vapor mode static parts */
  templates?: string[];
  /** Recoverable compiler warnings (Vapor mode) */
  warnings?: string[];
}

/** SFC block (template, script, style) */
export interface SfcBlock {
  /** Block content */
  content: string;
  /** Source location */
  loc: { start: number; end: number };
  /** Language (e.g., "ts", "scss") */
  lang?: string;
  /** External source URL */
  src?: string;
  /** Block attributes */
  attrs: Record<string, string | true>;
}

/** SFC script block */
export interface SfcScriptBlock extends SfcBlock {
  /** Whether this is a setup script */
  setup: boolean;
}

/** SFC style block */
export interface SfcStyleBlock extends SfcBlock {
  /** Whether the style is scoped */
  scoped: boolean;
  /** CSS module name */
  module?: string | true;
}

/** Compile-time macro artifact extracted from an SFC */
export interface MacroArtifact {
  /** Stable artifact kind */
  kind: string;
  /** Macro call name */
  name: string;
  /** Full macro call source */
  source: string;
  /** Extracted macro payload source */
  content: string;
  /** Ready-to-load virtual module code */
  moduleCode?: string;
  /** Absolute start offset in the SFC source */
  start: number;
  /** Absolute end offset in the SFC source */
  end: number;
}

/** SFC descriptor (parsed .vue file) */
export interface SfcDescriptor {
  /** Filename */
  filename: string;
  /** Original source */
  source: string;
  /** Template block */
  template?: SfcBlock;
  /** Script block */
  script?: SfcScriptBlock;
  /** Script setup block */
  scriptSetup?: SfcScriptBlock;
  /** Style blocks */
  styles: SfcStyleBlock[];
  /** Custom blocks */
  customBlocks: Array<{
    type: string;
    content: string;
    attrs: Record<string, string | true>;
  }>;
}

/** SFC parse options */
export interface SfcParseOptions {
  /** Filename for the SFC */
  filename?: string;
}

/** SFC compile options */
export interface SfcCompileOptions extends CompilerOptions {}

/** Result of SFC compilation */
export interface SfcCompileResult {
  descriptor: SfcDescriptor;
  template?: CompileResult;
  /** Compiled script result */
  script: {
    /** Generated JavaScript code */
    code: string;
    /** Binding metadata */
    bindings?: BindingMetadata;
  };
  css?: string;
  errors: string[];
  warnings: string[];
  macroArtifacts?: MacroArtifact[];
  /** Flat binding map for feeding a later template-only compile. */
  bindingMetadata?: Record<string, BindingType>;
  /** Present only when captureStages was requested. */
  stageCapture?: unknown;
}

/** JSX/TSX compile options */
export interface JsxCompileOptions {
  /** Source filename, used to infer the language when `lang` is omitted. */
  filename?: string;
  /**
   * Source language. Defaults to `"jsx"` (or is inferred from a `.tsx`
   * `filename`).
   */
  lang?: "jsx" | "tsx";
  /** JSX semantics; `"babel"` opts into @vue/babel-plugin-jsx compatibility. */
  jsxCompat?: "native" | "babel";
  /**
   * Default output mode: `true` compiles components to Vapor, `false`
   * (default) to VDOM. Per-component `"use vue:vapor"` / `"use vue:vdom"`
   * directives override this.
   */
  vapor?: boolean;
}

/** Result of JSX/TSX compilation */
export interface JsxCompileResult {
  /**
   * Generated render code for every component in the module, in source order,
   * concatenated.
   */
  code: string;
  /** Compilation errors */
  errors: string[];
  /** Compilation warnings */
  warnings: string[];
}

/** CSS compile options */
export interface CssCompileOptions {
  /** Scope ID for scoped CSS */
  scopeId?: string;
  /** Whether to scope the CSS */
  scoped?: boolean;
  /** Whether to minify */
  minify?: boolean;
  /** Whether to generate source map */
  sourceMap?: boolean;
  /** Filename for source map */
  filename?: string;
  /** Browser targets for CSS transformations */
  targets?: {
    chrome?: number;
    firefox?: number;
    safari?: number;
    edge?: number;
    ios?: number;
    android?: number;
  };
}

/** Result of CSS compilation */
export interface CssCompileResult {
  /** Generated CSS code */
  code: string;
  /** Source map (if requested) */
  map?: string;
  /** CSS variables used via v-bind() */
  cssVars: string[];
  /** Compilation errors */
  errors: string[];
  /** Compilation warnings */
  warnings: string[];
}

/** WASM Compiler class */
export declare class Compiler {
  constructor();

  /** Compile template to VDom render function */
  compile(template: string, options?: CompilerOptions): CompileResult;

  /** Compile template to Vapor mode */
  compileVapor(template: string, options?: CompilerOptions): CompileResult;

  /** Parse template to AST */
  parse(template: string, options?: CompilerOptions): object;

  /** Parse SFC (.vue file) */
  parseSfc(source: string, options?: SfcParseOptions): SfcDescriptor;

  /** Compile SFC (.vue file) */
  compileSfc(source: string, options?: SfcCompileOptions): SfcCompileResult;

  /** Compile CSS with LightningCSS */
  compileCss(css: string, options?: CssCompileOptions): CssCompileResult;

  /** Free the WASM memory (called automatically via Symbol.dispose) */
  free(): void;

  /** Disposable interface */
  [Symbol.dispose](): void;
}

/** Compile template to VDom render function */
export declare function compile(template: string, options?: CompilerOptions): CompileResult;

/** Compile template to Vapor mode */
export declare function compileVapor(template: string, options?: CompilerOptions): CompileResult;

/** Parse template to AST */
export declare function parseTemplate(template: string, options?: CompilerOptions): object;

/** Parse SFC (.vue file) */
export declare function parseSfc(source: string, options?: SfcParseOptions): SfcDescriptor;

/** Compile SFC (.vue file) */
export declare function compileSfc(source: string, options?: SfcCompileOptions): SfcCompileResult;

/** Compile JSX/TSX to render code */
export declare function compileJsx(source: string, options?: JsxCompileOptions): JsxCompileResult;

/** Compile CSS with LightningCSS */
export declare function compileCss(css: string, options?: CssCompileOptions): CssCompileResult;

/** Lint a Vue SFC */
export declare function lintSfc(source: string, options?: LintOptions): LintResult;

/**
 * Install a locale's flat JSON catalog for this module instance. Only English
 * is built in: pass the text of `@vizejs/locale-ja/messages.json` (or `-zh`)
 * to lint in that locale. Returns `true` when this call installed it.
 */
export declare function registerLocale(code: "ja" | "zh" | (string & {}), messagesJson: string): boolean;

/** Whether `code`'s messages are available: English always, `ja`/`zh` once registered. */
export declare function isLocaleRegistered(code: string): boolean;

/** Format a Vue SFC */
export declare function formatSfc(source: string, options?: FormatOptions): FormatResult;

/** Initialize the WASM module */
export declare function init(
  moduleOrPath?: RequestInfo | URL | Response | BufferSource | WebAssembly.Module,
): Promise<void>;

/** Check if the WASM module is initialized */
export declare function isInitialized(): boolean;

export default init;
