/**
 * The SFC main module: `load` serves the SFC text and `transform` compiles the
 * text the pipeline delivers, at @vitejs/plugin-vue's position. Host transforms
 * ordered before the compiler (Nuxt's `<DevOnly>` strip, #11641) therefore
 * reach the source, and those after it see the compiled module.
 */

import { classifyVitePluginRequest } from "@vizejs/native";

import type { HostResolve } from "../../../shared/sfc-src.ts";
import {
  getCompileOptionsForRequest as compileOptions,
  getEnvironmentCache,
  isDevServerForRequest,
  isHmrEnabledForRequest,
  shouldExtractCssForRequest,
  syncCollectedCssForFile,
  type VizePluginState,
} from "./state.ts";
import { getLoadableVueSfcPath, shouldLoadCompiledVueSfcPath } from "./load-sfc.ts";
import { normalizeStyleVirtualId } from "./style-request.ts";
import { registerSfcModule, normalizeVueServerRendererImport } from "./ssr-modules.ts";
import {
  type BuildWatchScope,
  createDependencyWatch,
  requestingServer,
  UNWATCHED_DEPENDENCY,
} from "./dependency-watches.ts";
import {
  adoptSiblingCompile,
  compileRequestedSfc,
  readSfcSource,
  reportBatchedWarnings,
  requestSfcCompile,
} from "./demand-compile.ts";
import { embedsInlineCss, generateOutputWithMap, hasDelegatedStyles } from "../utils/index.ts";
import { identitySourceMap, MappedModule, type SourceMapV3 } from "../utils/source-map.ts";
import { resolveCssImports } from "../utils/css.ts";
import { fromPluginVisibleVirtualId, isPluginVisibleSsrVirtualId } from "../virtual.ts";
import {
  rewriteDynamicTemplateImports,
  rewriteImportMetaGlobBase,
  rewriteStaticAssetUrls,
} from "../transform.ts";
import { transformVizeVirtualModule } from "./vite-transform.ts";
import { isPluginVueCustomElement } from "./plugin-vue-options.ts";
import { isServedFileAllowed, servedStylesheetRoots } from "./served-files.ts";
import { loadedSfcModule } from "./tree-shaking.ts";
import { TYPE_PROJECT_CHANGED_MESSAGE, watchTypeProject } from "./type-project-watches.ts";
import { evictCompiledModule } from "./compiled-module-cache.ts";
import { recordSfcLoad, recordSfcTransform } from "./sfc-source-history.ts";
import { siblingTargetFor, type BuildEnvironment } from "./sibling-compiles.ts";
import { findSfcJsxScript, lowerSfcJsx } from "./sfc-jsx.ts";
import { devRequestFacts, requestClassifier, type Classify } from "./request-facts.ts";

const SERVER_PLACEHOLDER_CODE = `import { createElementBlock, defineComponent } from "vue";
export default defineComponent({
  name: "ServerPlaceholder",
  render() {
    return createElementBlock("div");
  }
});
`;

export function getBoundaryPlaceholderCode(
  realPath: string,
  ssr: boolean,
  classify: Classify = classifyVitePluginRequest,
): string | null {
  const boundaryKind = classify(realPath).boundaryKind;
  if (ssr && boundaryKind === "client") {
    return SERVER_PLACEHOLDER_CODE;
  }
  if (!ssr && boundaryKind === "server") {
    return SERVER_PLACEHOLDER_CODE;
  }
  return null;
}

export interface SfcModuleRequest {
  realPath: string;
  /** The id itself names the SSR graph (`vize-ssr`, the legacy SSR prefix). */
  ssrId: boolean;
  /** A Vize virtual id, which Vite's define pass may skip. */
  virtual: boolean;
  /** Legacy `\0` ids keep the #884 glob base rewrite. */
  nullPrefixed: boolean;
}

/**
 * The SFC an id compiles as a whole component, or `null` for any other request.
 * A dev server answers each id once: the answer follows from the id and the
 * resolved `include`/`exclude` options alone.
 */
export function getSfcModuleRequest(state: VizePluginState, id: string): SfcModuleRequest | null {
  if (!id.includes(".vue")) return null;
  const facts = devRequestFacts(state);
  if (!facts) return sfcModuleRequestOf(state, id, classifyVitePluginRequest);
  return facts.remember("sfc-module", id, () =>
    sfcModuleRequestOf(state, id, facts.classify, true),
  );
}

function sfcModuleRequestOf(
  state: VizePluginState,
  id: string,
  classify: Classify,
  shared = false,
): SfcModuleRequest | null {
  const styleId = normalizeStyleVirtualId(id);
  if (classify(styleId).isVueStyleQuery) return null;
  const request = classify(id);
  const nullPrefixed = id.startsWith("\0");
  if (
    nullPrefixed &&
    request.isVueSfcPath &&
    (request.hasDefinePageQuery || request.hasMacroQuery)
  ) {
    return null;
  }

  const answer = (sfc: SfcModuleRequest) => (shared ? Object.freeze(sfc) : sfc);
  const visiblePath = fromPluginVisibleVirtualId(id, classify);
  if (request.isVizeVirtual || visiblePath) {
    const realPath = request.vizeVirtualPath ?? visiblePath ?? "";
    if (!realPath.endsWith(".vue") || !shouldLoadCompiledVueSfcPath(state, realPath)) return null;
    return answer({
      realPath,
      ssrId: request.isVizeSsrVirtual || isPluginVisibleSsrVirtualId(id, request),
      virtual: true,
      nullPrefixed,
    });
  }

  const realPath = getLoadableVueSfcPath(request, classify);
  if (!realPath) return null;
  const hasNuxtComponentQuery =
    !!request.querySuffix &&
    new URLSearchParams(request.querySuffix.slice(1)).has("nuxt_component");
  if (!shouldLoadCompiledVueSfcPath(state, realPath, hasNuxtComponentQuery)) return null;
  return answer({ realPath, ssrId: false, virtual: false, nullPrefixed });
}

/** Queue `sfc` for its environment's next batch, unless a placeholder stands in for it. */
function requestSfc(state: VizePluginState, sfc: SfcModuleRequest, ssr: boolean): void {
  if (getBoundaryPlaceholderCode(sfc.realPath, ssr, requestClassifier(state))) return;
  adoptSiblingCompile(state, sfc.realPath, sfc.ssrId || ssr);
  requestSfcCompile(getEnvironmentCache(state, sfc.ssrId || ssr), sfc.realPath);
}

/**
 * Tell the compile queue that an environment resolved `id`, when the id is an
 * SFC main module this environment compiles. See `demand-compile.ts`.
 */
export function requestResolvedSfc(
  state: VizePluginState,
  resolved: string | { id: string; external?: unknown } | null | undefined,
  ssr: boolean,
): void {
  if (!resolved || (typeof resolved !== "string" && resolved.external)) return;
  const sfc = getSfcModuleRequest(state, typeof resolved === "string" ? resolved : resolved.id);
  if (sfc) requestSfc(state, sfc, ssr);
}

/**
 * The SFC text a main module request starts the pipeline with, mapped to its
 * file when the compile emits a map.
 */
export function loadSfcModuleSource(
  state: VizePluginState,
  sfc: SfcModuleRequest,
  ssr: boolean,
): string | { code: string; map: SourceMapV3 } | null {
  // Vite's own load then answers for a file its `server.fs` rules refuse.
  if (!isServedFileAllowed(state, sfc.realPath, ssr)) return null;
  // A build compiles one snapshot of each source: what its first reader took
  // (a pre-compile, a batch, another environment's load) is what the module
  // loads. A dev server reads the file on every request.
  let source: string;
  try {
    source = readSfcSource(state, sfc.realPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  if (state.server !== null)
    recordSfcLoad(getEnvironmentCache(state, sfc.ssrId || ssr), sfc.realPath, source);
  // A load is a request too: a rebuild can load a module it resolved in an earlier build.
  requestSfc(state, sfc, ssr);
  if (!compileOptions(state, sfc.ssrId || ssr, sfc.realPath).sourceMap) return source;
  return { code: source, map: identitySourceMap(sfc.realPath, source) };
}

function shouldLogSfcWarnings(state: VizePluginState, realPath: string): boolean {
  if (!realPath.includes("node_modules")) return true;
  if ((state.mergedOptions.handleNodeModulesVue ?? true) === false) return false;
  return state.filter(realPath);
}

export type SfcModuleResult = { code: string; map: SourceMapV3 | null; moduleSideEffects?: false };

export interface SfcModuleTransformOptions {
  ssr?: boolean;
  addWatchFile?: (id: string) => void;
  /** How the build's watcher reads `addWatchFile`; ignored by the dev server. */
  buildWatchScope?: BuildWatchScope;
  resolve?: HostResolve;
  /** The environment of the request, whose build may have sibling environments. */
  environment?: BuildEnvironment;
}

/** Compile the SFC text `code` that the pipeline delivered for `sfc`. */
export async function transformSfcModule(
  state: VizePluginState,
  code: string,
  sfc: SfcModuleRequest,
  options: SfcModuleTransformOptions = {},
): Promise<SfcModuleResult> {
  const { realPath } = sfc;
  const environmentSsr = !!options.ssr;
  const placeholderCode = getBoundaryPlaceholderCode(
    realPath,
    environmentSsr,
    requestClassifier(state),
  );
  if (placeholderCode) {
    state.logger.log(`transform: using boundary placeholder for ${realPath}`);
    return { code: placeholderCode, map: null };
  }

  const isSsr = sfc.ssrId || environmentSsr;
  const currentBase = environmentSsr ? state.serverViteBase : state.clientViteBase;
  const cache = getEnvironmentCache(state, isSsr);
  if (state.server !== null) recordSfcTransform(cache, realPath, code);
  const customElement = isPluginVueCustomElement(state.mergedOptions, realPath);
  const extractCss = shouldExtractCssForRequest(state, isSsr) && !customElement;
  const logWarnings = shouldLogSfcWarnings(state, realPath);
  const compile = () => {
    state.logger.log(`transform: compiling ${realPath}`);
    return compileRequestedSfc(state, realPath, code, isSsr, {
      resolve: options.resolve,
      logWarnings,
      ...(state.server === null
        ? { sibling: siblingTargetFor(options.environment, isSsr, state.filesystemEpoch) }
        : {}),
    });
  };
  const server = requestingServer(options.environment, state.server);
  const watchDependency = createDependencyWatch(
    server,
    options.addWatchFile,
    options.buildWatchScope,
  );
  // The load hook supplies this source itself, so Vite never reaches the
  // filesystem fallback that watches outside files. Register before compiling
  // so an edit can also repair a component whose first compilation fails.
  if (sfc.nullPrefixed && options.addWatchFile) options.addWatchFile(realPath);
  else if (state.server) watchDependency?.(realPath);
  adoptSiblingCompile(state, realPath, isSsr);
  const cached = cache.get(realPath);
  const reused = cached?.source === code ? cached : undefined;
  // Another file's batch may have compiled this one; its warnings belong here.
  if (reused) reportBatchedWarnings(cache, realPath, code, logWarnings);
  let compiled = reused ?? (await compile());
  const watchProject = () =>
    watchTypeProject(
      state.cache,
      compiled.typeProject,
      watchDependency,
      undefined,
      server?.watcher,
    );
  let typeProjectCurrent = watchProject();
  // A cached compile (the `buildStart` pre-compile, or an earlier request)
  // can predate a rewrite of its TypeScript project that no hot update
  // reported: Nuxt rewrites `.nuxt/tsconfig.*.json` while the dev server
  // starts, and its watcher ignores the build directory (#12871). Compile the
  // unchanged source again against the current project instead of failing.
  if (!typeProjectCurrent && reused) {
    compiled = await compile();
    typeProjectCurrent = watchProject();
  }
  if (!typeProjectCurrent) {
    evictCompiledModule(cache, realPath);
    throw new Error(TYPE_PROJECT_CHANGED_MESSAGE);
  }
  syncCollectedCssForFile({ ...state, extractCss }, realPath, compiled);
  // Compiler inputs only need filesystem watches, not runtime import edges.
  if (watchDependency && watchDependency !== UNWATCHED_DEPENDENCY) {
    for (const dependency of new Set(compiled.dependencies ?? [])) watchDependency(dependency);
  }

  const hasDelegated = hasDelegatedStyles(compiled);
  const outputOptions = {
    isProduction: state.isProduction,
    isDev: isHmrEnabledForRequest(state, isSsr, options.environment),
    isDevServer: isDevServerForRequest(state, options.environment),
    ssr: isSsr,
    hmrUpdateType: environmentSsr ? undefined : state.pendingHmrUpdateTypes.get(realPath),
    extractCss,
    customElement,
    filePath: realPath,
    root: state.root,
  };
  if (compiled.css && !hasDelegated && embedsInlineCss(compiled, outputOptions)) {
    compiled = {
      ...compiled,
      css: resolveCssImports(
        compiled.css,
        realPath,
        state.cssAliasRules,
        state.server !== null,
        currentBase,
        servedStylesheetRoots(state, !!isSsr),
      ),
    };
  }
  const assembled = generateOutputWithMap(compiled, outputOptions);
  const jsxScript = findSfcJsxScript(code);
  const emitted = jsxScript
    ? lowerSfcJsx(state, realPath, jsxScript, assembled, {
        ssr: isSsr,
        logWarnings,
        compiled,
        source: code,
      })
    : assembled;
  // Each rewrite below substitutes inside a single line, but they go through
  // `MappedModule` anyway so the map cannot silently drift if one ever does not.
  const rewritten = new MappedModule(
    isSsr ? normalizeVueServerRendererImport(emitted.code) : emitted.code,
    emitted.map,
  );
  rewritten.edit(rewriteDynamicTemplateImports(rewritten.code, state.dynamicImportAliasRules));
  rewritten.edit(rewriteStaticAssetUrls(rewritten.code, state.dynamicImportAliasRules));
  // File-based IDs let Vite retain authored glob keys and resolve outside root.
  // Only legacy null-prefixed modules still need the #884 compatibility rewrite.
  if (sfc.nullPrefixed) {
    rewritten.edit(rewriteImportMetaGlobBase(rewritten.code, realPath, state.root));
  }
  rewritten.edit(registerSfcModule(state, rewritten.code, realPath, isSsr));
  const result = loadedSfcModule(
    rewritten.code,
    rewritten.map,
    state.isProduction,
    isSsr,
    compiled,
  );
  // Define replacements stay within a line, so the compiled map still holds.
  const defined = await transformVizeVirtualModule(state, result.code, realPath, isSsr);
  return defined ? { ...result, code: defined.code } : result;
}
