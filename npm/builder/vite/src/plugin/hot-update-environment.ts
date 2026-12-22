import type {
  DevEnvironment,
  EnvironmentModuleNode,
  HmrContext,
  HotUpdateOptions,
  ViteDevServer,
} from "vite";

import { toPluginVisibleVirtualId } from "../virtual.ts";
import { ownersOfFile } from "./compiled-module-cache.ts";
import {
  collectModulesByFile,
  getVueModuleFileCandidates,
  preferAcceptingClientModules,
} from "./hmr-module-graph.ts";
import { handleHotUpdateHook } from "./hmr.ts";
import type { VizePluginState } from "./state.ts";

export async function handleHotUpdateEnvironmentHook(
  state: VizePluginState,
  environment: DevEnvironment,
  options: HotUpdateOptions,
): Promise<EnvironmentModuleNode[] | void> {
  const isClient = environment.name === "client" || environment.name === "browser";

  const server = {
    moduleGraph: environment.moduleGraph,
    ws: {
      send: environment.hot.send.bind(environment.hot),
    },
  } as unknown as ViteDevServer;
  let recompileFailed = false;
  const modules = await handleHotUpdateHook(
    state,
    { ...options, server } as unknown as HmrContext,
    {
      ensureAcceptingClientModule: isClient
        ? (vueFile) =>
            environment.moduleGraph.ensureEntryFromUrl(toPluginVisibleVirtualId(vueFile), false)
        : undefined,
      requireAcceptingClientModule: isClient,
      recompileVueFile: isClient,
      compileTransformedSfc: isClient
        ? async (file, modules) => {
            const module = modules.values().next().value;
            if (!module) throw new Error(`Missing client SFC module for ${file}`);
            state.pendingHmrUpdateTypes.delete(file);
            environment.moduleGraph.invalidateModule(module);
            // Execute the real plugin contexts, filters and ordering, including host pre transforms.
            // The hook invalidates this generated module again after classifying the actual compile,
            // so the browser receives the resulting HMR type without compiling the SFC twice.
            const result = await environment.transformRequest(module.url);
            const compiled = state.cache.get(file);
            if (!result || !compiled)
              throw new Error(`Failed to transform the updated SFC ${file}`);
            return compiled;
          }
        : undefined,
      resolve: (request, importer) => environment.pluginContainer.resolveId(request, importer),
      onRecompileError: () => {
        recompileFailed = true;
      },
    },
  );

  // A failed re-compilation must keep Vite's default handling so the developer
  // gets an update or an error overlay instead of a silently stale page.
  if (recompileFailed) {
    if (options.modules.length > 0) return undefined;
    // The watcher named the SFC by a link that no module has as its file, so
    // Vite's default finds nothing to update. Name the modules of its owners.
    const refused = new Set(
      ownersOfFile(state.cache, options.file).flatMap((owner) => [
        ...preferAcceptingClientModules(
          collectModulesByFile(server, getVueModuleFileCandidates(owner)),
          isClient,
          true,
        ),
      ]),
    );
    return refused.size > 0 ? ([...refused] as unknown as EnvironmentModuleNode[]) : undefined;
  }

  if (
    isClient &&
    modules === undefined &&
    options.file.endsWith(".vue") &&
    state.filter(options.file)
  ) {
    return [];
  }
  return modules as EnvironmentModuleNode[] | void;
}
