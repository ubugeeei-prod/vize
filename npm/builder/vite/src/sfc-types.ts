import type { SfcErrorDetail } from "./compile-error.ts";
import type { ExperimentalCompileFlags } from "./experimental-options.ts";
import type { ModuleOutputInfo } from "./utils/module-output.js";

export interface TypeProjectContext {
  root: string;
  revision: string;
}

export interface SfcCompileOptionsNapi extends ExperimentalCompileFlags {
  whitespace?: "condense" | "preserve" | "vue2-line-breaks" | "vue2-preserve";
  filename?: string;
  mode?: "module" | "function";
  sourceMap?: boolean;
  ssr?: boolean;
  vapor?: boolean;
  /** Extract Nuxt page metadata; enabled by the Nuxt integration only. */
  nuxtPageMeta?: boolean;
  /** Fallback tsconfig for imported macro types when no user project owns the file. */
  typeResolutionFallbackTsconfig?: string;
  customRenderer?: boolean;
  customElements?: string[];
  /** Digest of the registered `vue.plugins` plan whose directive contracts apply. */
  pluginPlan?: string;
  templateSyntax?: "standard" | "strict" | "quirks";
  vaporIndexedIf?: boolean;
  runtimeModuleName?: string;
  runtimeGlobalName?: string;
  vueVersion?: string;
  scopeId?: string;
  styleTrim?: boolean;
  templateCacheHandlers?: boolean;
  templateComments?: boolean;
  templateHoistStatic?: boolean;
  templatePrefixIdentifiers?: boolean;
  /** Inline the render into setup() and keep the ES module. */
  inlineTemplate?: boolean;
  /** Drop dev-only prop runtime types. */
  isProd?: boolean;
}

export interface MacroArtifact {
  kind: string;
  name: string;
  source: string;
  content: string;
  moduleCode?: string;
  start: number;
  end: number;
}

export interface NativeStyleBlockInfo {
  /** Raw style content (uncompiled for preprocessor langs) */
  content: string;
  /** External source path from `<style src>`, when present */
  src?: string | null;
  /** `src` is a module the bundler keeps external, imported as is */
  external?: boolean;
  /** Language of the style block (e.g., "css", "scss", "less", "sass", "stylus") */
  lang?: string | null;
  /** Whether the style block has the scoped attribute */
  scoped: boolean;
  /** Whether the style block has the module attribute */
  module: boolean;
  /** CSS Modules binding name for named module attributes */
  moduleName?: string | null;
  /** Index of this style block in the SFC */
  index: number;
}

/** Native custom block. The tag name is `blockType`, not `type`. */
export interface NativeCustomBlockInfo {
  blockType: string;
  content: string;
  src?: string | null;
  attrs?: Array<{ name: string; value?: string | null }> | null;
  index: number;
}

/** Custom block handed to Vite. `type` is the native `blockType`. */
export interface CustomBlockInfo {
  type: string;
  content: string;
  src?: string | null;
  /** Non-boolean attributes keep their value; boolean attributes are `true`. */
  attrs: Record<string, string | true>;
  index: number;
}

export interface SfcCompileResultNapi {
  typeProject?: TypeProjectContext;
  code: string;
  /**
   * Source Map v3 document (JSON) describing `code`, present only when
   * `sourceMap` was requested and an emitted token maps to the authored file
   * (#3399). Its single `sources` entry is the authored `.vue` path.
   */
  map?: string;
  css?: string;
  errors: string[];
  /** `errors` one by one and located; absent without errors and from older bindings. */
  errorDetails?: SfcErrorDetail[];
  warnings: string[];
  templateHash?: string;
  styleHash?: string;
  scriptHash?: string;
  hasScoped: boolean;
  styles: NativeStyleBlockInfo[];
  /** Absent when an older binding did not return custom blocks. */
  customBlocks?: NativeCustomBlockInfo[];
  macroArtifacts?: MacroArtifact[];
  moduleShape?: ModuleOutputInfo;
}

export type CompileSfcFn = (
  source: string,
  options?: SfcCompileOptionsNapi,
) => SfcCompileResultNapi;

export interface StyleBlockInfo {
  /** Raw style content (uncompiled for preprocessor langs) */
  content: string;
  /** External source path from `<style src>`, when present */
  src?: string | null;
  /** Language of the style block (e.g., "css", "scss", "less", "sass", "stylus") */
  lang: string | null;
  /** Whether the style block has the scoped attribute */
  scoped: boolean;
  /** CSS Modules: true for unnamed `module`, or the binding name for `module="name"` */
  module: boolean | string;
  /** Index of this style block in the SFC */
  index: number;
}

export interface CompiledModule {
  /** Shared configuration authority; its watch inputs are registered once. */
  typeProject?: TypeProjectContext;
  /**
   * The SFC text this module was compiled from. A module answers only for this
   * text; the pre-compile cache stores its hash instead.
   */
  source?: string;
  code: string;
  /**
   * Source Map v3 document (JSON) describing `code`, when the compiler was
   * asked for one (#3399). Absent when source maps are off, when the SFC has no
   * script block, and for the rspack and unplugin builders, which do not request
   * maps. Persisted with the rest of the module in the pre-compile cache.
   */
  map?: string;
  css?: string;
  scopeId: string;
  hasScoped: boolean;
  templateHash?: string;
  styleHash?: string;
  scriptHash?: string;
  /** Compile-time macro artifacts extracted from the source SFC */
  macroArtifacts?: MacroArtifact[];
  /** Per-block style metadata extracted from the source SFC */
  styles?: StyleBlockInfo[];
  /**
   * Custom blocks. Absent on old cache entries and hand-built fixtures;
   * absence means the module emits no custom-block imports.
   */
  customBlocks?: CustomBlockInfo[];
  /** Files loaded through SFC `src` imports */
  dependencies?: string[];
  /**
   * Module shape reported by the native compiler, so `generateOutput` need not
   * re-parse the emitted module (#3425). Every compile here carries it (#11544);
   * the rspack and unplugin builders never set it and fall back to parsing.
   */
  moduleShape?: ModuleOutputInfo;
}
