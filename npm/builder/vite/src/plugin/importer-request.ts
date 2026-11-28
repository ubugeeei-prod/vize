import { classifyVitePluginRequest } from "@vizejs/native";
import type { VizePluginState } from "./state.ts";

export function classifyImporterRequest(
  importer: string | undefined,
): ReturnType<typeof classifyVitePluginRequest> | null {
  return importer ? classifyVitePluginRequest(importer) : null;
}

/** Dev imports reuse one exact immutable id; builds asked directly still classify afresh. */
export function classifyDevImporterRequest(
  state: VizePluginState,
  importer: string | undefined,
): ReturnType<typeof classifyVitePluginRequest> | null {
  if (!importer) return null;
  if (state.server === null) return classifyVitePluginRequest(importer);
  const cached = state.viteImporterRequest;
  if (cached?.id === importer) return cached.request;
  const request = classifyVitePluginRequest(importer);
  state.viteImporterRequest = { id: importer, request };
  return request;
}
