import fs from "node:fs";
import path from "node:path";
import { isRelativeSfcSrc } from "../../../shared/sfc-src.ts";

/** Keep a leading # for package imports. Queries may contain slashes and .. segments. */
export function srcRequestPath(request: string): string {
  const end = request.search(/(?!^)[?#]/);
  return end < 0 ? request : request.slice(0, end);
}

/** Aliases can add a suffix, but a resolved directory can itself contain a #. */
export function resolvedSrcFilename(id: string): string {
  for (const { index } of id.matchAll(/[?#]/g)) {
    const file = id.slice(0, index);
    if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
  }
  return id;
}

/** Rspack resolves generated imports from the SFC, even for an inlined block. */
export function rebaseSrcRequest(request: string, block: string, owner: string): string {
  if (!isRelativeSfcSrc(request)) return request;
  const file = srcRequestPath(request);
  const target = path.resolve(path.dirname(block), file);
  const relative = path.relative(path.dirname(owner), target).replaceAll("\\", "/");
  const specifier =
    isRelativeSfcSrc(relative) || path.isAbsolute(relative) ? relative : `./${relative}`;
  return specifier + request.slice(file.length);
}
