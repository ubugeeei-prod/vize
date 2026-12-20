/**
 * Batch-compilation types, split out of `types.ts` so that module stays inside
 * the per-file source-length budget.
 */

import type { SfcErrorDetail } from "./compile-error.ts";
import type { ExperimentalCompileFlags } from "./experimental-options.ts";
import type { ModuleOutputInfo } from "./utils/module-output.ts";
import type { MacroArtifact, NativeStyleBlockInfo } from "./types.ts";
import type { TypeProjectContext } from "./sfc-types.ts";

export interface BatchFileInput {
  path: string;
  source: string;
  /** Project-relative scope identity shared with on-demand compilation. */
  scopeId?: string;
}

export interface BatchFileResult {
  typeProject?: TypeProjectContext;
  path: string;
  code: string;
  /**
   * Source Map v3 document (JSON) describing `code`, present only when
   * `includeSourceMap` was requested and an emitted token maps to the
   * authored file (#3399).
   */
  map?: string;
  css?: string;
  scopeId: string;
  hasScoped: boolean;
  errors: string[];
  /** `errors` one by one and located; absent without errors and from older bindings. */
  errorDetails?: SfcErrorDetail[];
  warnings: string[];
  templateHash?: string;
  styleHash?: string;
  scriptHash?: string;
  /** Compile-time macro artifacts extracted from the source SFC */
  macroArtifacts?: MacroArtifact[];
  /** Per-block style metadata extracted from the source SFC */
  styles?: NativeStyleBlockInfo[];
  /**
   * Shape of the emitted module, reported by the native compiler so consumers
   * need not re-parse it (#3425). Absent when the module did not parse.
   */
  moduleShape?: ModuleOutputInfo;
}

export interface BatchCompileOptionsNapi extends ExperimentalCompileFlags {
  whitespace?: "condense" | "preserve" | "vue2-line-breaks" | "vue2-preserve";
  mode?: "module" | "function";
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
  styleTrim?: boolean;
  templateCacheHandlers?: boolean;
  templateComments?: boolean;
  templateHoistStatic?: boolean;
  templatePrefixIdentifiers?: boolean;
  /** Inline the render into setup() and keep the ES module. */
  inlineTemplate?: boolean;
  /** Drop dev-only prop runtime types. */
  isProd?: boolean;
  threads?: number;
  /**
   * Include per-block style metadata (incl. `styles[].content`). Default OFF.
   * `code`/`css` are always returned; this opts into the extra CSS-modules /
   * preprocessor metadata the bundler pipeline needs.
   */
  includeStyles?: boolean;
  /** Include parsed custom blocks. Default OFF. */
  includeCustomBlocks?: boolean;
  /** Include compile-time macro artifacts. Default OFF. */
  includeMacroArtifacts?: boolean;
  /** Include template/style/script content hashes (for HMR). Default OFF. */
  includeHashes?: boolean;
  /**
   * Emit a Source Map v3 document per file (`map`). Default OFF.
   *
   * The pre-compile batch is the path every build takes, so a production build
   * with source maps on has to be able to ask for them here (#3399).
   */
  includeSourceMap?: boolean;
  /**
   * Give consecutive results with equal `dependencies` one frozen array
   * instead of a fresh mutable array each. Default OFF.
   */
  shareDependencyArrays?: boolean;
}

export interface BatchCompileResultWithFiles {
  results: BatchFileResult[];
  successCount: number;
  failedCount: number;
  timeMs: number;
}

export type CompileSfcBatchWithResultsFn = (
  files: BatchFileInput[],
  options?: BatchCompileOptionsNapi,
) => BatchCompileResultWithFiles;
