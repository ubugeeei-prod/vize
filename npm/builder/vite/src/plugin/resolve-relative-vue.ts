import { classifyVitePluginRequest, splitViteIdQuery } from "@vizejs/native";

import type { VizePluginState } from "./state.ts";
import { toPluginVisibleVirtualId } from "../virtual.ts";

type ViteResolveResult = { id: string; external?: boolean } | null;

interface ResolveContext {
  environment?: { name?: string };
  resolve(
    id: string,
    importer?: string,
    options?: { skipSelf: boolean },
  ): Promise<ViteResolveResult>;
}

type ResolveWithVite = (
  ctx: ResolveContext,
  state: VizePluginState,
  id: string,
  importer?: string,
  options?: { skipSelf: boolean },
) => Promise<ViteResolveResult>;

export function cleanVueSfcImporter(
  importer: string,
  request: ReturnType<typeof classifyVitePluginRequest> | null,
  classify: typeof classifyVitePluginRequest = classifyVitePluginRequest,
): string {
  let cleanImporter = request?.normalizedFsId ?? request?.normalizedVuePath ?? importer;

  if (cleanImporter.startsWith("/@id/__x00__")) {
    cleanImporter = cleanImporter.slice("/@id/__x00__".length);
  } else if (cleanImporter.startsWith("__x00__")) {
    cleanImporter = cleanImporter.slice("__x00__".length);
  }

  return classify(cleanImporter).normalizedVuePath;
}

export async function resolveRelativeVueSfcImport(
  ctx: ResolveContext,
  state: VizePluginState,
  id: string,
  cleanImporter: string,
  isSsrRequest: boolean,
  isDependencyScan: boolean,
  resolveWithVite: ResolveWithVite,
): Promise<string | { id: string; external?: boolean } | null> {
  if (!id.startsWith("./") && !id.startsWith("../")) {
    return null;
  }

  const { request, querySuffix } = splitViteIdQuery(id);
  if (!request.endsWith(".vue")) {
    return null;
  }

  const resolved = await resolveWithVite(ctx, state, id, cleanImporter, { skipSelf: true });
  if (!resolved) {
    return null;
  }

  const resolvedRequest = classifyVitePluginRequest(resolved.id);
  const resolvedPath = resolvedRequest.normalizedFsId ?? resolvedRequest.normalizedVuePath;
  if (!resolvedPath || !resolvedPath.endsWith(".vue")) {
    return resolved;
  }

  const effectiveQuery = resolvedRequest.querySuffix || querySuffix;
  // Asset queries keep Vite's resolved module instead of compiling a component.
  if (effectiveQuery) {
    const params = new URLSearchParams(effectiveQuery.slice(1));
    if (
      params.has("raw") ||
      params.has("url") ||
      params.has("worker") ||
      params.has("sharedworker")
    ) {
      return resolved;
    }
  }
  return isDependencyScan
    ? resolvedPath
    : toPluginVisibleVirtualId(resolvedPath, isSsrRequest, effectiveQuery);
}
