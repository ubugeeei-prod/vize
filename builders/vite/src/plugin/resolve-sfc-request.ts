import fs from "node:fs";
import path from "node:path";
import type { classifyVitePluginRequest } from "@vizejs/native";
import type { VizePluginState } from "./state.ts";

export function shouldCompileVueSfcRequest(
  request: ReturnType<typeof classifyVitePluginRequest>,
): boolean {
  if (
    !request.isVueSfcPath ||
    request.isVueStyleQuery ||
    request.hasMacroQuery ||
    request.hasDefinePageQuery
  ) {
    return false;
  }

  if (!request.querySuffix) {
    return true;
  }

  const params = new URLSearchParams(request.querySuffix.slice(1));
  if (
    params.has("raw") ||
    params.has("url") ||
    params.has("worker") ||
    params.has("sharedworker")
  ) {
    return false;
  }

  return params.has("nuxt_component");
}

export function compiledSfcImporter(
  state: VizePluginState,
  request: ReturnType<typeof classifyVitePluginRequest> | null,
): string | null {
  if (state.server !== null || !request || request.isVueSfcPath || request.querySuffix) return null;
  const file = request.normalizedFsId ?? request.path;
  if (!path.isAbsolute(file) || !/\.vue\.tsx?$/.test(file)) return null;
  // Some build hosts expose a compiled SFC without its virtual marker. A real
  // TypeScript file owns that name; only an absent script backed by an SFC is ours.
  if (fs.existsSync(file)) return null;
  const source = file.replace(/\.tsx?$/, "");
  return state.cache.has(source) || fs.existsSync(source) ? source : null;
}
