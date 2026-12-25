import fs from "node:fs";

import type { HostResolve } from "../../../shared/sfc-src.ts";
import { parseCustomBlockQuery } from "../custom-blocks.ts";
import { getCustomBlockRequestFile } from "./custom-block-load.ts";
import { compileRequestedSfc, readSfcSource } from "./demand-compile.ts";
import { LOAD_ID_FILTER } from "./load.ts";
import { shouldLoadCompiledVueSfcPath } from "./load-sfc.ts";
import { getStyleSourcePath, normalizeStyleVirtualId } from "./load-style.ts";
import { isForeignVueMacroRequest } from "./macro-ownership.ts";
import { requestClassifier } from "./request-facts.ts";
import { isServedFileAllowed } from "./served-files.ts";
import { getEnvironmentCache, type VizePluginState } from "./state.ts";

/** A cached host can request only a block while this plugin's SFC cache is cold. */
export async function prepareBlockLoad(
  state: VizePluginState,
  id: string,
  ssr: boolean,
  resolve: HostResolve,
): Promise<void> {
  if (!LOAD_ID_FILTER.some((pattern) => pattern.test(id)) || isForeignVueMacroRequest(id)) return;
  const request = requestClassifier(state)(normalizeStyleVirtualId(id));
  const file = request.isVueStyleQuery
    ? getStyleSourcePath(state, request, ssr)
    : parseCustomBlockQuery(id) && request.isVueSfcPath
      ? getCustomBlockRequestFile(state, request.path)
      : null;
  if (!file || !isServedFileAllowed(state, file, ssr)) return;
  const compiled =
    getEnvironmentCache(state, ssr).get(file) ?? state.cache.get(file) ?? state.ssrCache.get(file);
  if (compiled || !shouldLoadCompiledVueSfcPath(state, file) || !fs.existsSync(file)) return;
  // Use the demand compiler's resolver preparation and in-flight coordination
  // before the synchronous block loaders consume the owner's compiled result.
  await compileRequestedSfc(state, file, readSfcSource(state, file), ssr, { resolve });
}
