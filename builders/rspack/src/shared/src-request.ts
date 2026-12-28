import path from "node:path";
import { isRelativeSfcSrc } from "../../../shared/sfc-src.ts";

/** Rspack resolves generated imports from the SFC, even for an inlined block. */
export function rebaseSrcRequest(request: string, block: string, owner: string): string {
  if (!isRelativeSfcSrc(request)) return request;
  const target = path.resolve(path.dirname(block), request);
  const relative = path.relative(path.dirname(owner), target).replaceAll("\\", "/");
  return isRelativeSfcSrc(relative) || path.isAbsolute(relative) ? relative : `./${relative}`;
}
