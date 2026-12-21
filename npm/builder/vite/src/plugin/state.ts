/**
 * Plugin state type and the caches derived from it.
 *
 * The pre-compilation pass itself lives in `./precompile-run.ts`.
 */

import type { ResolvedConfig, ViteDevServer } from "vite";
import type { classifyVitePluginRequest } from "@vizejs/native";

import type { VizeOptions, CompiledModule } from "../types.ts";
import { resolveCssImports, type CssAliasRule } from "../utils/css.ts";
import type { SfcSrcResolutions } from "../../../shared/sfc-src.ts";
import { hasDelegatedStyles } from "../utils/index.ts";
import { type DynamicImportAliasRule } from "../virtual.ts";
import { createLogger } from "../transform.ts";
import type { HmrUpdateType } from "../hmr.ts";
import type { FilesystemEpoch } from "./filesystem-epoch.ts";
import type { PrecompileFileMetadata } from "./precompile.ts";
import type { DevRequestFacts } from "./request-facts.ts";
import {
  resolvePluginVueCompileOptions,
  type PluginVueCompileOptions,
} from "./plugin-vue-options.ts";

export {
  DEFAULT_PRECOMPILE_BATCH_MAX_BYTES,
  DEFAULT_PRECOMPILE_BATCH_SIZE,
  DEFAULT_PRECOMPILE_IGNORE_PATTERNS,
  chunkPrecompileFiles,
  diffPrecompileFiles,
  hasFileMetadataChanged,
  isPrecompileSfcPath,
  normalizePrecompileBatchSize,
  type PrecompileChunkOptions,
  type PrecompileDiff,
  type PrecompileFileMetadata,
} from "./precompile.ts";

export interface VizePluginState {
  cache: Map<string, CompiledModule>;
  ssrCache: Map<string, CompiledModule>;
  /**
   * The window in which the pre-compile's source snapshots hold (see
   * `filesystem-epoch.ts`). Optional so a state literal without it keeps
   * reading every source from the filesystem.
   */
  filesystemEpoch?: FilesystemEpoch;
  collectedCss: Map<string, string>;
  precompileMetadata: Map<string, PrecompileFileMetadata>;
  /** SSR scan metadata is separate because client and SSR outputs are distinct. */
  ssrPrecompileMetadata?: Map<string, PrecompileFileMetadata>;
  pendingHmrUpdateTypes: Map<string, HmrUpdateType>;
  viteResolveCache?: Map<string, Promise<{ id: string; external?: boolean } | null>>;
  /** One classification for adjacent dev imports from the same module. */
  viteImporterRequest?: { id: string; request: ReturnType<typeof classifyVitePluginRequest> };
  /** A dev server's answers about its module ids (`request-facts.ts`). */
  requestFacts?: DevRequestFacts;
  isProduction: boolean;
  /**
   * Whether Vite's own `build.sourcemap` asks for source maps (#3399).
   *
   * The documented compiler default is "development on, production off", but a
   * production build that turns `build.sourcemap` on is asking for exactly the
   * maps that default would suppress, so it overrides the production half.
   *
   * Optional so a caller that builds a state literal without it keeps the
   * previous behaviour (dev on, production off) rather than failing to compile.
   */
  viteBuildSourcemap?: boolean;
  root: string;
  /** The root Vite serves; `root` can be a project directory above it. */
  viteRoot?: string;
  /**
   * Vite's resolved `cacheDir`; pre-bundled dependencies live in its `deps`
   * directories. Vitest moves it under `node_modules/.vite/vitest/<hash>`, so
   * the optimized Vue entry cannot be recognized by a fixed path. Optional so a
   * state literal without it falls back to Vite's default layout.
   */
  viteCacheDir?: string;
  clientViteBase: string;
  serverViteBase: string;
  server: ViteDevServer | null;
  filter: (id: string) => boolean;
  scanPatterns: string[] | null;
  precompileBatchSize: number;
  ignorePatterns: string[];
  mergedOptions: VizeOptions;
  /** Digest of the registered `vue.plugins` plan, when the config declares one. */
  pluginPlan?: string;
  fileCompilerOptions?: (file: string) => VizeOptions;
  compilerScopeIdentity?: unknown;
  initialized: boolean;
  dynamicImportAliasRules: DynamicImportAliasRule[];
  cssAliasRules: CssAliasRule[];
  /** Bundler-resolved `src` module requests, per SFC path (see `src-requests.ts`). */
  srcResolutions?: Map<string, SfcSrcResolutions>;
  extractCss: boolean;
  componentsCssFileName: string;
  clientViteDefine: Record<string, string>;
  serverViteDefine: Record<string, string>;
  logger: ReturnType<typeof createLogger>;
}

/** Use the requesting server's config when Nuxt shares a plugin across servers. */
export function isHmrEnabledForRequest(
  state: Pick<VizePluginState, "server">,
  ssr: boolean,
  environment?: { getTopLevelConfig?: () => Pick<ResolvedConfig, "server"> },
): boolean {
  if (ssr || state.server === null) return false;
  const config = environment?.getTopLevelConfig?.() ?? state.server.config;
  // Vitest's disabled-HMR hot stub has no data and must not receive the bridge.
  return config?.server.hmr !== false;
}

/** Filename metadata follows the requesting dev server, including SSR and disabled HMR. */
export function isDevServerForRequest(
  state: Pick<VizePluginState, "server">,
  environment?: { getTopLevelConfig?: () => Pick<ResolvedConfig, "command"> },
): boolean {
  if (!state.server) return false;
  const command = environment?.getTopLevelConfig?.()?.command ?? state.server.config?.command;
  return command !== "build";
}

export function getEnvironmentCache(
  state: Pick<VizePluginState, "cache" | "ssrCache">,
  ssr: boolean,
): Map<string, CompiledModule> {
  return ssr ? state.ssrCache : state.cache;
}

/**
 * Whether this build already holds `file`, which makes probing for it
 * redundant: it compiled the file, or an environment of the build took the
 * file's source snapshot. A dev server always asks the filesystem instead: a
 * file can be deleted while its module stays cached, and its import must then
 * reach the host's resolver.
 */
export function isHeldByBuild(
  state: Pick<VizePluginState, "cache" | "ssrCache" | "server" | "filesystemEpoch">,
  file: string,
): boolean {
  if (state.server !== null) return false;
  return (
    state.cache.has(file) ||
    state.ssrCache.has(file) ||
    state.filesystemEpoch?.knownSource(file) !== undefined
  );
}

export type CompileOptionsForRequest = {
  root?: string;
  sourceMap: boolean;
  ssr: boolean;
  vapor: boolean;
  nuxtPageMeta?: boolean;
  /** Fallback tsconfig for imported macro types when no user project owns the file. */
  typeResolutionFallbackTsconfig?: string;
  mode?: "module" | "function";
  customRenderer: boolean;
  customElements?: string[];
  pluginPlan?: string;
  templateSyntax: "standard" | "strict" | "quirks";
  vaporIndexedIf?: boolean;
  runtimeModuleName?: string;
  runtimeGlobalName?: string;
  vueVersion?: string | number;
  inlineTemplate?: boolean;
  isProd?: boolean;
  srcResolutions?: ReadonlyMap<string, SfcSrcResolutions>;
} & PluginVueCompileOptions &
  Partial<
    Pick<
      VizeOptions,
      | "experimentalInTagComments"
      | "experimentalPatternedTemplate"
      | "experimentalSelfComponent"
      | "experimentalStrictSlotChildren"
      | "experimentalServerScript"
      | "templateSourceMap"
    >
  >;

export function getCompileOptionsForRequest(
  state: Pick<
    VizePluginState,
    "isProduction" | "mergedOptions" | "viteBuildSourcemap" | "fileCompilerOptions"
  > &
    Partial<Pick<VizePluginState, "root" | "srcResolutions" | "pluginPlan">>,
  ssr: boolean,
  file?: string,
): CompileOptionsForRequest {
  const mergedOptions =
    file === undefined
      ? state.mergedOptions
      : (state.fileCompilerOptions?.(file) ?? state.mergedOptions);
  const options: CompileOptionsForRequest = {
    ...(state.root ? { root: state.root } : {}),
    ...(state.srcResolutions?.size ? { srcResolutions: state.srcResolutions } : {}),
    sourceMap: mergedOptions?.sourceMap ?? (!state.isProduction || !!state.viteBuildSourcemap),
    ssr,
    // A Vapor server build renders through the SSR compiler in Vapor mode, so
    // the client's Vapor runtime can hydrate its markup.
    vapor: mergedOptions?.vapor ?? false,
    customRenderer: mergedOptions?.customRenderer ?? false,
    templateSyntax: mergedOptions?.templateSyntax ?? "standard",
    // Vue keeps template comments in development and drops them in production.
    // An explicit template.compilerOptions.comments overrides this default.
    templateComments: !state.isProduction,
    ...resolvePluginVueCompileOptions(mergedOptions ?? {}),
  };

  if (mergedOptions?.typeResolutionFallbackTsconfig !== undefined) {
    options.typeResolutionFallbackTsconfig = mergedOptions.typeResolutionFallbackTsconfig;
  }
  if (mergedOptions?.nuxtPageMeta !== undefined) {
    options.nuxtPageMeta = mergedOptions.nuxtPageMeta;
  }
  if (mergedOptions?.customElements !== undefined) {
    options.customElements = mergedOptions.customElements;
  }
  if (state.pluginPlan !== undefined) {
    options.pluginPlan = state.pluginPlan;
  }
  if (mergedOptions?.mode !== undefined) {
    options.mode = mergedOptions.mode;
  }
  if (mergedOptions?.vaporIndexedIf !== undefined) {
    options.vaporIndexedIf = mergedOptions.vaporIndexedIf;
  }
  if (mergedOptions?.runtimeModuleName !== undefined) {
    options.runtimeModuleName = mergedOptions.runtimeModuleName;
  }
  if (mergedOptions?.runtimeGlobalName !== undefined) {
    options.runtimeGlobalName = mergedOptions.runtimeGlobalName;
  }
  if (mergedOptions?.vueVersion !== undefined) {
    options.vueVersion = mergedOptions.vueVersion;
  }
  if (mergedOptions?.experimentalInTagComments) {
    options.experimentalInTagComments = true;
  }
  if (mergedOptions?.experimentalPatternedTemplate) {
    options.experimentalPatternedTemplate = true;
  }
  if (mergedOptions?.experimentalSelfComponent) {
    options.experimentalSelfComponent = true;
  }
  if (mergedOptions?.experimentalStrictSlotChildren) {
    options.experimentalStrictSlotChildren = true;
  }
  if (mergedOptions?.experimentalServerScript) {
    options.experimentalServerScript = true;
  }
  if (mergedOptions?.templateSourceMap && options.sourceMap) {
    options.templateSourceMap = true;
  }

  // Client production matches @vitejs/plugin-vue: inline the render into setup
  // and drop dev-only prop runtime types. SSR keeps a separate render. A
  // standalone `mode: "function"` compile already chooses its own shape.
  if (state.isProduction) {
    options.isProd = true;
    if (!ssr && options.mode !== "function") {
      options.inlineTemplate = true;
    }
  }

  return options;
}

export function syncCollectedCssForFile(
  state: Pick<VizePluginState, "extractCss" | "collectedCss" | "cssAliasRules">,
  filePath: string,
  compiled: CompiledModule | undefined,
): void {
  if (!compiled || !state.extractCss) {
    return;
  }

  if (compiled.styles?.length) {
    state.collectedCss.delete(filePath);
    return;
  }

  if (compiled.css && !hasDelegatedStyles(compiled)) {
    state.collectedCss.set(
      filePath,
      resolveCssImports(compiled.css, filePath, state.cssAliasRules, false),
    );
  } else {
    state.collectedCss.delete(filePath);
  }
}

export function shouldExtractCssForRequest(
  state: Pick<VizePluginState, "isProduction">,
  ssr: boolean,
): boolean {
  return state.isProduction && !ssr;
}

export function clearBuildCaches(
  state: Pick<
    VizePluginState,
    | "cache"
    | "collectedCss"
    | "pendingHmrUpdateTypes"
    | "precompileMetadata"
    | "ssrPrecompileMetadata"
    | "ssrCache"
    | "viteResolveCache"
  >,
): void {
  state.cache.clear();
  state.ssrCache.clear();
  state.collectedCss.clear();
  state.precompileMetadata.clear();
  state.ssrPrecompileMetadata?.clear();
  state.pendingHmrUpdateTypes.clear();
  state.viteResolveCache?.clear();
}
