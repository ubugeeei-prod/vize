import type { SfcSrcResolutions } from "../../shared/sfc-src.ts";
import type { BatchCompileOptionsNapi, SfcCompileOptionsNapi } from "./types.ts";
import { generateScopeId } from "./utils/index.ts";
import type { PluginVueCompileOptions } from "./plugin/plugin-vue-options.ts";

export interface CompileFileOptions extends PluginVueCompileOptions {
  /** Vite project root used to derive checkout-independent scope identities. */
  root?: string;
  sourceMap: boolean;
  /** Map the render back to the template as well; see `VizeOptions.templateSourceMap`. */
  templateSourceMap?: boolean;
  ssr: boolean;
  vapor: boolean;
  nuxtPageMeta?: boolean;
  /** Fallback tsconfig for imported macro types when no user project owns the file. */
  typeResolutionFallbackTsconfig?: string;
  mode?: "module" | "function";
  customRenderer?: boolean;
  customElements?: string[];
  /** Digest of the registered `vue.plugins` plan whose directive contracts apply. */
  pluginPlan?: string;
  templateSyntax?: "standard" | "strict" | "quirks";
  experimentalInTagComments?: boolean;
  experimentalPatternedTemplate?: boolean;
  experimentalSelfComponent?: boolean;
  experimentalStrictSlotChildren?: boolean;
  experimentalServerScript?: boolean;
  vaporIndexedIf?: boolean;
  runtimeModuleName?: string;
  runtimeGlobalName?: string;
  vueVersion?: string | number;
  inlineTemplate?: boolean;
  isProd?: boolean;
  /** Bundler-resolved `src` module requests, per SFC path. */
  srcResolutions?: ReadonlyMap<string, SfcSrcResolutions>;
}

export interface CompileBatchOptions extends PluginVueCompileOptions {
  /** Vite project root used to derive checkout-independent scope identities. */
  root?: string;
  sourceMap: boolean;
  /** Map the render back to the template as well; see `VizeOptions.templateSourceMap`. */
  templateSourceMap?: boolean;
  ssr: boolean;
  vapor: boolean;
  nuxtPageMeta?: boolean;
  /** Fallback tsconfig for imported macro types when no user project owns the file. */
  typeResolutionFallbackTsconfig?: string;
  mode?: "module" | "function";
  customRenderer?: boolean;
  customElements?: string[];
  /** Digest of the registered `vue.plugins` plan whose directive contracts apply. */
  pluginPlan?: string;
  templateSyntax?: "standard" | "strict" | "quirks";
  experimentalInTagComments?: boolean;
  experimentalPatternedTemplate?: boolean;
  experimentalSelfComponent?: boolean;
  experimentalStrictSlotChildren?: boolean;
  experimentalServerScript?: boolean;
  vaporIndexedIf?: boolean;
  runtimeModuleName?: string;
  runtimeGlobalName?: string;
  vueVersion?: string | number;
  inlineTemplate?: boolean;
  isProd?: boolean;
  /** Bundler-resolved `src` module requests, per SFC path. */
  srcResolutions?: ReadonlyMap<string, SfcSrcResolutions>;
}

export function buildCompileFileOptions(
  filePath: string,
  options: CompileFileOptions,
  scopeId = generateScopeId(filePath, options.root, options.isProd ?? false),
): SfcCompileOptionsNapi {
  return {
    filename: filePath,
    sourceMap: options.sourceMap,
    ssr: options.ssr,
    vapor: options.vapor,
    ...(options.vaporIndexedIf === undefined ? {} : { vaporIndexedIf: options.vaporIndexedIf }),
    ...(options.nuxtPageMeta === undefined ? {} : { nuxtPageMeta: options.nuxtPageMeta }),
    ...(options.typeResolutionFallbackTsconfig === undefined
      ? {}
      : { typeResolutionFallbackTsconfig: options.typeResolutionFallbackTsconfig }),
    ...(options.whitespace === undefined ? {} : { whitespace: options.whitespace }),
    customRenderer: options.customRenderer ?? false,
    ...(options.customElements === undefined ? {} : { customElements: options.customElements }),
    ...(options.pluginPlan === undefined ? {} : { pluginPlan: options.pluginPlan }),
    experimentalInTagComments: options.experimentalInTagComments ?? false,
    experimentalPatternedTemplate: options.experimentalPatternedTemplate ?? false,
    experimentalSelfComponent: options.experimentalSelfComponent ?? false,
    experimentalStrictSlotChildren: options.experimentalStrictSlotChildren ?? false,
    experimentalServerScript: options.experimentalServerScript ?? false,
    ...(options.templateSourceMap ? { templateSourceMap: true } : {}),
    scopeId: `data-v-${scopeId}`,
    styleTrim: options.styleTrim,
    ...(options.propsDestructure === undefined
      ? {}
      : { propsDestructure: options.propsDestructure }),
    ...(options.templateCacheHandlers === undefined
      ? {}
      : { templateCacheHandlers: options.templateCacheHandlers }),
    ...(options.templateComments === undefined
      ? {}
      : { templateComments: options.templateComments }),
    ...(options.templateHoistStatic === undefined
      ? {}
      : { templateHoistStatic: options.templateHoistStatic }),
    ...(options.templatePrefixIdentifiers === undefined
      ? {}
      : { templatePrefixIdentifiers: options.templatePrefixIdentifiers }),
    ...(options.inlineTemplate === undefined ? {} : { inlineTemplate: options.inlineTemplate }),
    ...(options.isProd === undefined ? {} : { isProd: options.isProd }),
    ...(options.mode === undefined ? {} : { mode: options.mode }),
    ...(options.templateSyntax === undefined ? {} : { templateSyntax: options.templateSyntax }),
    ...(options.runtimeModuleName === undefined
      ? {}
      : { runtimeModuleName: options.runtimeModuleName }),
    ...(options.runtimeGlobalName === undefined
      ? {}
      : { runtimeGlobalName: options.runtimeGlobalName }),
    ...(options.vueVersion == null ? {} : { vueVersion: String(options.vueVersion) }),
  };
}

export function buildCompileBatchOptions(options: CompileBatchOptions): BatchCompileOptionsNapi {
  return {
    ssr: options.ssr,
    vapor: options.vapor,
    ...(options.vaporIndexedIf === undefined ? {} : { vaporIndexedIf: options.vaporIndexedIf }),
    ...(options.nuxtPageMeta === undefined ? {} : { nuxtPageMeta: options.nuxtPageMeta }),
    ...(options.typeResolutionFallbackTsconfig === undefined
      ? {}
      : { typeResolutionFallbackTsconfig: options.typeResolutionFallbackTsconfig }),
    ...(options.whitespace === undefined ? {} : { whitespace: options.whitespace }),
    customRenderer: options.customRenderer ?? false,
    ...(options.customElements === undefined ? {} : { customElements: options.customElements }),
    ...(options.pluginPlan === undefined ? {} : { pluginPlan: options.pluginPlan }),
    experimentalInTagComments: options.experimentalInTagComments ?? false,
    experimentalPatternedTemplate: options.experimentalPatternedTemplate ?? false,
    experimentalSelfComponent: options.experimentalSelfComponent ?? false,
    experimentalStrictSlotChildren: options.experimentalStrictSlotChildren ?? false,
    experimentalServerScript: options.experimentalServerScript ?? false,
    ...(options.templateSourceMap ? { templateSourceMap: true } : {}),
    // Opt into exactly the optional payloads the bundler pipeline consumes:
    // per-block style metadata, custom blocks, macro artifacts, and HMR hashes.
    includeStyles: true,
    includeCustomBlocks: true,
    includeMacroArtifacts: true,
    includeHashes: true,
    // The plugin only reads `dependencies` (it copies them into each module),
    // so components with one list share one frozen array across the boundary.
    shareDependencyArrays: true,
    // Also part of the pre-compile cache key, so a run that wants maps cannot
    // be served entries compiled without them (#3399).
    includeSourceMap: options.sourceMap,
    styleTrim: options.styleTrim,
    ...(options.propsDestructure === undefined
      ? {}
      : { propsDestructure: options.propsDestructure }),
    ...(options.templateCacheHandlers === undefined
      ? {}
      : { templateCacheHandlers: options.templateCacheHandlers }),
    ...(options.templateComments === undefined
      ? {}
      : { templateComments: options.templateComments }),
    ...(options.templateHoistStatic === undefined
      ? {}
      : { templateHoistStatic: options.templateHoistStatic }),
    ...(options.templatePrefixIdentifiers === undefined
      ? {}
      : { templatePrefixIdentifiers: options.templatePrefixIdentifiers }),
    ...(options.inlineTemplate === undefined ? {} : { inlineTemplate: options.inlineTemplate }),
    ...(options.isProd === undefined ? {} : { isProd: options.isProd }),
    ...(options.mode === undefined ? {} : { mode: options.mode }),
    ...(options.templateSyntax === undefined ? {} : { templateSyntax: options.templateSyntax }),
    ...(options.runtimeModuleName === undefined
      ? {}
      : { runtimeModuleName: options.runtimeModuleName }),
    ...(options.runtimeGlobalName === undefined
      ? {}
      : { runtimeGlobalName: options.runtimeGlobalName }),
    ...(options.vueVersion == null ? {} : { vueVersion: String(options.vueVersion) }),
  };
}
