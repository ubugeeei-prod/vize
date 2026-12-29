import type { LoaderContext } from "@rspack/core";
import { extractStyleBlocks } from "../shared/utils.ts";
import type { StyleBlockInfo, VizeStyleLoaderOptions } from "../types/index.ts";
import { createStyleCache } from "./style-cache.ts";

/** Share raw descriptors only. Each request still applies its own CSS transforms. */
export const sfcStyleBlocks = createStyleCache<StyleBlockInfo[]>();

export function styleBlocksFor(loader: LoaderContext<VizeStyleLoaderOptions>, source: string) {
  const cached = sfcStyleBlocks.get(loader, source);
  if (cached) return cached;
  // A standalone request or a watch rebuild can skip the main loader.
  const styles = extractStyleBlocks(source);
  if (styles.length > 1) sfcStyleBlocks.set(loader, source, styles);
  return styles;
}
