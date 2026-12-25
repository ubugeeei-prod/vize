import type { HmrContext, ModuleNode } from "vite";
import fs from "node:fs";
import path from "node:path";

import type { VizePluginState } from "./state.ts";
import type { CompiledModule } from "../types.ts";
import { wasSfcRewritten } from "./sfc-source-history.ts";
import { evictCompiledModule, ownersOfDependency, ownersOfFile } from "./compiled-module-cache.ts";
import {
  detectHmrUpdateType,
  hasCustomBlockChanges,
  hasHmrChanges,
  hasStyleChanges,
  type HmrUpdateType,
  VIZE_RERENDER_EVENT,
} from "../hmr.ts";
import { collectCustomBlockModules } from "./custom-block-hmr.ts";
import { hasDelegatedStyles } from "../utils/index.ts";
import { resolveCssImports } from "../utils/css.ts";
import { servedStylesheetRoots } from "./served-files.ts";
import {
  collectModulesByFile,
  getStyleModuleFileCandidates,
  getVueModuleFileCandidates,
  invalidateModules,
  preferAcceptingClientModules,
} from "./hmr-module-graph.ts";
import { isPluginVueCustomElement } from "./plugin-vue-options.ts";
import type { HostResolve } from "../../../shared/sfc-src.ts";
import { prepareSfcSrcRequests } from "./src-requests.ts";
import { compileHotUpdatedSfc } from "./hot-update-compiles.ts";
import { typeProjectDependencyRoots } from "./type-project-watches.ts";

// State copies share a client cache; failed saves must share recovery ownership too.
const failedHotUpdates = new WeakMap<VizePluginState["cache"], Set<string>>();

export const VIZE_COMPONENTS_CSS_BASENAME = "vize-components.css";
export const VIZE_COMPONENTS_CSS_FILE = `assets/${VIZE_COMPONENTS_CSS_BASENAME}`;

type GenerateBundleItem =
  | {
      type: "chunk";
      isEntry?: boolean;
      isDynamicEntry?: boolean;
      viteMetadata?: {
        importedCss?: Set<string>;
      };
    }
  | {
      type?: string;
    };

type GenerateBundle = Record<string, GenerateBundleItem>;

type HotUpdateHookOptions = {
  ensureAcceptingClientModule?: (vueFile: string) => Promise<ModuleNode>;
  requireAcceptingClientModule?: boolean;
  /** Direct SFC edits are recompiled once by the client; dependencies reach every environment. */
  recompileVueFile?: boolean;
  onRecompileError?: (error: unknown) => void;
  /** The dev server's resolver, for the SFC's `src` module requests. */
  resolve?: HostResolve;
  /** Re-run Vite's complete source pipeline when a host changed the compiler input. */
  compileTransformedSfc?: (file: string, modules: Set<ModuleNode>) => Promise<CompiledModule>;
};

/**
 * The cached SFCs that pulled `dependencyFile` in through
 * `<script src>` / `<template src>` / `<style src>`.
 *
 * This runs as the first statement of every hot update, before the `.vue` fast
 * path, so editing an ordinary SFC pays for it too. It used to walk both caches
 * end to end with a `path.resolve` per dependency, which made HMR latency grow
 * with the number of components in the project; the caches now carry a reverse
 * index of both logical and physical paths that answers it in constant time.
 * See `compiled-module-cache.ts`.
 */
function getVueFilesDependingOn(
  state: VizePluginState,
  dependencyFile: string,
): { owners: string[]; clientOwners: Set<string> } {
  const dependencies = [
    path.resolve(dependencyFile),
    ...typeProjectDependencyRoots(state.cache, dependencyFile),
  ];
  const owners = new Set<string>();
  const clientOwners = new Set<string>();

  for (const cache of [state.cache, state.ssrCache]) {
    for (const dependency of dependencies) {
      for (const vueFile of ownersOfDependency(cache, dependency)) {
        owners.add(vueFile);
        if (cache === state.cache) clientOwners.add(vueFile);
      }
    }
  }

  return { owners: [...owners], clientOwners };
}

export async function handleHotUpdateHook(
  state: VizePluginState,
  ctx: HmrContext,
  options: HotUpdateHookOptions = {},
): Promise<import("vite").ModuleNode[] | void> {
  const { file, server, read } = ctx;

  const { owners: dependencyOwners, clientOwners: clientDependencyOwners } = getVueFilesDependingOn(
    state,
    file,
  );
  if (dependencyOwners.length > 0) {
    const affectedModules: Set<import("vite").ModuleNode> = new Set();

    for (const vueFile of dependencyOwners) {
      const collectedModules = collectModulesByFile(server, getVueModuleFileCandidates(vueFile));
      const modules = options.requireAcceptingClientModule
        ? preferAcceptingClientModules(collectedModules, true, true)
        : collectedModules;
      if (options.requireAcceptingClientModule && modules.size === 0) {
        if (!options.ensureAcceptingClientModule || !clientDependencyOwners.has(vueFile)) continue;
        try {
          const ensured = await options.ensureAcceptingClientModule(vueFile);
          modules.add(ensured);
        } catch (error) {
          state.logger.error(`Failed to restore the client HMR owner for ${vueFile}:`, error);
          options.onRecompileError?.(error);
          return;
        }
      }

      evictCompiledModule(state.cache, vueFile);
      evictCompiledModule(state.ssrCache, vueFile);
      state.collectedCss.delete(vueFile);
      state.precompileMetadata.delete(vueFile);
      state.pendingHmrUpdateTypes.set(vueFile, "full-reload");

      for (const module of modules) {
        server.moduleGraph.invalidateModule(module);
        affectedModules.add(module);
      }

      state.logger.log(
        `Invalidated ${path.relative(state.root, vueFile)} because ${path.relative(
          state.root,
          file,
        )} changed`,
      );
    }

    return [...affectedModules];
  }

  if (options.recompileVueFile === false) return ctx.modules;
  if (!file.endsWith(".vue")) return;

  const cachedOwners = new Set([
    ...ownersOfFile(state.cache, file),
    ...ownersOfFile(state.ssrCache, file),
  ]);
  const vueFiles = cachedOwners.size > 0 ? [...cachedOwners] : state.filter(file) ? [file] : [];
  if (vueFiles.length === 0) return;

  let source: Promise<string> | undefined;
  const readSource = () => (source ??= read());
  const affected = new Set<ModuleNode>();
  const rerenderIds: string[] = [];
  let useDefaultHandling = false;
  try {
    for (const vueFile of vueFiles) {
      const modules = await handleVueFileHotUpdate(
        state,
        ctx,
        vueFile,
        readSource,
        options,
        rerenderIds,
      );
      if (modules === undefined) useDefaultHandling = true;
      else for (const module of modules) affected.add(module);
    }
  } catch (error) {
    state.logger.error(`Re-compilation failed for ${file}:`, error);
    options.onRecompileError?.(error);
    return;
  }
  // Sent before Vite's update, so the re-executed module knows this save is
  // the one its template-only update type was computed for.
  if (rerenderIds.length > 0) {
    server.ws.send({ type: "custom", event: VIZE_RERENDER_EVENT, data: { ids: rerenderIds } });
  }
  if (affected.size > 0) return [...affected];
  return useDefaultHandling ? undefined : [];
}

async function handleVueFileHotUpdate(
  state: VizePluginState,
  ctx: HmrContext,
  file: string,
  readSource: () => Promise<string>,
  options: HotUpdateHookOptions,
  rerenderIds: string[],
): Promise<ModuleNode[] | void> {
  const { server } = ctx;
  const initialModules = options.requireAcceptingClientModule
    ? preferAcceptingClientModules(
        collectModulesByFile(server, getVueModuleFileCandidates(file)),
        true,
        true,
      )
    : undefined;
  if (initialModules?.size === 0) {
    // An unloaded client graph needs no eager compile. Still invalidate the
    // old products so the next client or SSR request cannot reuse this edit's
    // previous output, even when a host changes the module's public spelling.
    evictCompiledModule(state.cache, file);
    evictCompiledModule(state.ssrCache, file);
    state.collectedCss.delete(file);
    state.precompileMetadata.delete(file);
    state.pendingHmrUpdateTypes.delete(file);
    return [];
  }
  const source = await readSource();
  let prevCompiled = state.cache.get(file);

  if (options.resolve) await prepareSfcSrcRequests(state, options.resolve, file, source);
  // The other SFCs this wave of hot updates changed compile in the same batch.
  const {
    compiled: newCompiled,
    repeated,
    ssr: ssrCompiled,
  } = await (
    prevCompiled && options.compileTransformedSfc && wasSfcRewritten(state.cache, file)
      ? options
          .compileTransformedSfc(
            file,
            initialModules ?? collectModulesByFile(server, getVueModuleFileCandidates(file)),
          )
          .then((compiled) => ({ compiled, repeated: false, ssr: undefined }))
      : compileHotUpdatedSfc(state, file, source)
  ).catch((error: unknown) => {
    // Keep the last good client product to classify repairs and preserve setup
    // state. An exact undo still needs an update to dismiss the error (#14326).
    let failed = failedHotUpdates.get(state.cache);
    if (!failed) failedHotUpdates.set(state.cache, (failed = new Set()));
    failed.add(file);
    evictCompiledModule(state.ssrCache, file);
    state.precompileMetadata.delete(file);
    state.pendingHmrUpdateTypes.delete(file);
    throw error;
  });
  // A file reported twice in one wave: the first report carries the update.
  if (repeated) prevCompiled = newCompiled;
  // The SSR output compiled with it, or none: the SSR request compiles again.
  state.ssrCache.delete(file);
  if (ssrCompiled) state.ssrCache.set(file, ssrCompiled);

  try {
    const stat = fs.statSync(file);
    state.precompileMetadata.set(file, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
    });
  } catch {
    state.precompileMetadata.delete(file);
  }

  const recovering = failedHotUpdates.get(state.cache)?.delete(file) ?? false;
  const changed = hasHmrChanges(prevCompiled, newCompiled);
  if (!changed && !recovering) {
    state.pendingHmrUpdateTypes.delete(file);
    state.logger.log(`Re-compiled: ${path.relative(state.root, file)} (no-op)`);
    return [];
  }

  const detected = detectHmrUpdateType(prevCompiled, newCompiled);
  const updateType: HmrUpdateType =
    recovering && (!changed || detected === "style-only") ? "template-only" : detected;
  state.logger.log(`Re-compiled: ${path.relative(state.root, file)} (${updateType})`);

  const collectedModules =
    initialModules ?? collectModulesByFile(server, getVueModuleFileCandidates(file));
  const modules = preferAcceptingClientModules(
    collectedModules,
    options.requireAcceptingClientModule,
    true,
  );
  const customElement = isPluginVueCustomElement(state.mergedOptions, file);

  if (customElement && updateType === "style-only") {
    if (modules.size > 0) {
      state.pendingHmrUpdateTypes.set(file, "full-reload");
      invalidateModules(server, modules);
      return [...modules];
    }
    state.pendingHmrUpdateTypes.delete(file);
    return [];
  }

  // Client SFC styles are imported as Vite CSS modules even when they are
  // plain CSS. Invalidate those modules so Vite reruns the configured CSS
  // transformer before sending the style update to the browser.
  if (newCompiled.styles?.length && updateType === "style-only") {
    const affectedModules = collectStyleModules(server, file, newCompiled);
    if (affectedModules.size > 0) return [...affectedModules];
    if (modules.size > 0) return [...modules];
    return [];
  }

  if (updateType === "style-only" && newCompiled.css && !hasDelegatedStyles(newCompiled)) {
    state.pendingHmrUpdateTypes.delete(file);
    server.ws.send({
      type: "custom",
      event: "vize:update",
      data: {
        id: newCompiled.scopeId,
        type: "style-only",
        css: resolveCssImports(
          newCompiled.css,
          file,
          state.cssAliasRules,
          true,
          state.clientViteBase,
          servedStylesheetRoots(state, false),
        ),
      },
    });
    return [];
  }

  if (modules.size > 0) {
    state.pendingHmrUpdateTypes.set(file, updateType);
    if (updateType === "template-only") rerenderIds.push(newCompiled.scopeId);
    invalidateModules(server, modules);
    const affected = new Set(modules);
    // A save that changes the template (or script) together with a style
    // reports a non-style update type, but the style modules are separate Vite
    // modules and keep stale CSS unless they are invalidated here as well
    // (#7742). Custom-block modules are the same kind of edge: the user plugin
    // only re-runs when that module is invalidated.
    if (newCompiled.styles?.length && hasStyleChanges(prevCompiled, newCompiled)) {
      const styleModules = collectStyleModules(server, file, newCompiled);
      invalidateModules(server, styleModules);
      for (const module of styleModules) affected.add(module);
    }
    if (hasCustomBlockChanges(prevCompiled, newCompiled)) {
      const blockModules = collectCustomBlockModules(server, file, newCompiled);
      invalidateModules(server, blockModules);
      for (const module of blockModules) affected.add(module);
    }
    return [...affected];
  }

  state.pendingHmrUpdateTypes.delete(file);
}

function collectStyleModules(
  server: import("vite").ViteDevServer,
  file: string,
  compiled: NonNullable<ReturnType<VizePluginState["cache"]["get"]>>,
): Set<import("vite").ModuleNode> {
  const styleModules: Set<import("vite").ModuleNode> = new Set();
  for (const block of compiled.styles ?? []) {
    const params = new URLSearchParams();
    params.set("vue", "");
    params.set("type", "style");
    params.set("index", String(block.index));
    if (block.scoped) params.set("scoped", `data-v-${compiled.scopeId}`);
    params.set("lang", block.lang ?? "css");
    if (block.module !== false) {
      params.set("module", typeof block.module === "string" ? block.module : "");
    }
    const styleId = `${file}?${params.toString()}`;
    for (const mod of collectModulesByFile(server, getStyleModuleFileCandidates(styleId))) {
      styleModules.add(mod);
    }
  }
  return styleModules;
}

export function handleGenerateBundleHook(
  state: VizePluginState,
  emitFile: (file: { type: "asset"; fileName: string; source: string }) => void,
  bundle: GenerateBundle,
): void {
  if (!state.extractCss || state.collectedCss.size === 0) {
    return;
  }

  let allCss = "";
  for (const css of state.collectedCss.values()) {
    allCss += allCss ? `\n\n${css}` : css;
  }
  if (allCss.trim()) {
    const cssFileName = state.componentsCssFileName || VIZE_COMPONENTS_CSS_FILE;
    emitFile({
      type: "asset",
      fileName: cssFileName,
      source: allCss,
    });
    attachComponentsCssToEntryChunks(bundle, cssFileName);
    state.logger.log(`Extracted CSS to ${cssFileName} (${state.collectedCss.size} components)`);
  }
}

export function resolveComponentsCssFileName(assetsDir: string | undefined): string {
  const normalizedAssetsDir = (assetsDir || "assets").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");

  if (!normalizedAssetsDir || normalizedAssetsDir === ".") {
    return VIZE_COMPONENTS_CSS_BASENAME;
  }

  return `${normalizedAssetsDir}/${VIZE_COMPONENTS_CSS_BASENAME}`;
}

function attachComponentsCssToEntryChunks(bundle: GenerateBundle, cssFileName: string): void {
  for (const item of Object.values(bundle)) {
    if (item.type !== "chunk" || (!item.isEntry && !item.isDynamicEntry)) {
      continue;
    }

    item.viteMetadata ??= {};
    item.viteMetadata.importedCss ??= new Set<string>();
    item.viteMetadata.importedCss.add(cssFileName);
  }
}
