/** Native compiler API types used by the Rspack adapter. */
import type { JsxErrorDetailNapi, SfcErrorDetailNapi } from "@vizejs/native";

// Native API Types

/** Native SFC compiler options surfaced through the Rspack adapter. */
export interface SfcCompileOptionsNapi {
  filename?: string;
  sourceMap?: boolean;
  /** Include template render mappings when source maps are enabled. @default false */
  templateSourceMap?: boolean;
  ssr?: boolean;
  vapor?: boolean;
  /** Use indexed Vapor createIf branches. Defaults to the project's Vue version. */
  vaporIndexedIf?: boolean;
  /** Compile templates for a custom renderer. @default false */
  customRenderer?: boolean;
  /** Tag patterns that compile directly to native elements in templates. */
  customElements?: string[];
  /** Module for generated Vue helpers. Authored imports and SSR helpers keep their sources. @default "vue" */
  runtimeModuleName?: string;
  /** Template syntax compatibility mode */
  templateSyntax?: "standard" | "strict" | "quirks";
  /** Whitespace handling for template text. @default "condense" */
  whitespace?: "condense" | "preserve" | "vue2-line-breaks" | "vue2-preserve";
  /** Transform destructured props reactively, keep plain bindings, or reject destructuring. */
  propsDestructure?: boolean | "error";
  /** Preserve template comments in the generated render function. */
  templateComments?: boolean;
  /** Hoist eligible static template expressions. */
  templateHoistStatic?: boolean;
  /** Cache eligible template event handlers across renders. */
  templateCacheHandlers?: boolean;
  experimentalInTagComments?: boolean;
  experimentalPatternedTemplate?: boolean;
  experimentalSelfComponent?: boolean;
  experimentalStrictSlotChildren?: boolean;
  experimentalServerScript?: boolean;
  /** Preserve TypeScript in output when true */
  isTs?: boolean;
  /** Scope ID for scoped CSS (e.g., "data-v-abc123") */
  scopeId?: string;
}

/** Style-block metadata returned by the native SFC compiler. */
export interface StyleBlockNapi {
  content: string;
  src?: string;
  lang?: string;
  scoped: boolean;
  module: boolean;
  moduleName?: string;
  index: number;
}

/** Attribute attached to a native custom-block record. */
export interface SfcBlockAttributeNapi {
  name: string;
  value?: string;
}

/** Custom-block metadata returned by the native SFC compiler. */
export interface CustomBlockNapi {
  blockType: string;
  content: string;
  src?: string;
  attrs: SfcBlockAttributeNapi[];
  index: number;
}

/** Compile-time macro artifact extracted from an SFC. */
export interface MacroArtifact {
  kind: string;
  name: string;
  source: string;
  content: string;
  moduleCode?: string;
  start: number;
  end: number;
}

/** Native SFC compiler result consumed by the Rspack adapter. */
export interface SfcCompileResultNapi {
  code: string;
  css?: string;
  /** Source map v3 JSON when requested from the native compiler. */
  map?: string;
  errors: string[];
  errorDetails?: SfcErrorDetailNapi[];
  warnings: string[];
  hasScoped: boolean;
  styles: StyleBlockNapi[];
  customBlocks: CustomBlockNapi[];
  macroArtifacts?: MacroArtifact[];
}

// JSX Compile API Types

/** Options for the native `compileJsx`. */
export interface JsxCompileOptionsNapi {
  /** Source filename, used to infer the language when `lang` is omitted. */
  filename?: string;
  /** Source language: "jsx" or "tsx". Inferred from a `.tsx` filename. */
  lang?: string;
  /**
   * Default output mode (`"vdom"` | `"vapor"`); mirrors `compiler.jsxMode` and
   * wins over `vapor`. Per-component `"use vue:*"` directives still override it.
   */
  jsxMode?: "vdom" | "vapor";
  /** JSX semantics; `"babel"` opts into @vue/babel-plugin-jsx compatibility. */
  jsxCompat?: "native" | "babel";
  /** Legacy default-mode toggle: `true` → Vapor, `false` (default) → VDOM. */
  vapor?: boolean;
  /** Emit a v3 source map for the generated render code (#1533). */
  sourceMap?: boolean;
}

/** A JSX component's extracted `<style scoped>` block (#1495, #1533). */
export interface JsxScopedStyleNapi {
  /** Generated scope id, e.g. `data-v-1a2b3c4d`, already applied to the CSS. */
  scopeId: string;
  /** Scope-rewritten CSS, with the `data-v-<hash>` attribute applied. */
  css: string;
}

/** Result of the native `compileJsx`. */
export interface JsxCompileResultNapi {
  /**
   * Generated render code for the module: the deduplicated runtime-helper
   * preamble followed by every component's render code (the helper imports are
   * no longer dropped, #1533).
   */
  code: string;
  /**
   * v3 source map (JSON) for `code`, present only when `sourceMap` was requested
   * and the module is a single component. `null`/absent otherwise (#1533).
   */
  map?: string;
  /** Error-severity diagnostic messages. */
  errors: string[];
  errorDetails?: JsxErrorDetailNapi[];
  /** Warning-severity diagnostic messages. */
  warnings: string[];
  /**
   * Extracted `<style scoped>` blocks across the module's components, in source
   * order (#1495). Empty when no component had a `<style scoped>`. Each entry's
   * CSS is already scope-rewritten; the plugin emits it through the same style
   * path SFC `<style>` blocks use (#1533).
   */
  scopedStyles: JsxScopedStyleNapi[];
}

// CSS Compile API Types

/** Optional browser-version targets for native CSS compilation. */
export interface CssCompileTargets {
  chrome?: number;
  firefox?: number;
  safari?: number;
  edge?: number;
  ios?: number;
  android?: number;
}

/** Options accepted by the native CSS compiler. */
export interface CssCompileOptions {
  /** Filename for error reporting. @default undefined */
  filename?: string;
  /** Whether to apply scoped CSS transformation. @default false */
  scoped?: boolean;
  /**
   * Scope ID for scoped CSS. Must be the full attribute (e.g., "data-v-abc123").
   * @default undefined
   */
  scopeId?: string;
  /** Whether to generate source maps. @default false */
  sourceMap?: boolean;
  /** Whether to minify the output. @default false */
  minify?: boolean;
  /** Whether to enable custom media query resolution. @default false */
  customMedia?: boolean;
  /** Browser targets for autoprefixing. @default undefined */
  targets?: CssCompileTargets;
}

/** Native CSS compiler output and diagnostics. */
export interface CssCompileResult {
  /** Compiled CSS code */
  code: string;
  /** Source map (null until implemented) */
  map?: string | null;
  /** CSS variables found (v-bind() expressions) */
  cssVars: string[];
  /** Errors during compilation */
  errors: string[];
  /** Warnings during compilation */
  warnings: string[];
}
