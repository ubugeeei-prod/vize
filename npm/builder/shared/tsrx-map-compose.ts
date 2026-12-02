/** Loaded only by a map-enabled subsequent transform. */
import sources from "webpack-sources";
import { requireOriginalTsrxMap, requireTsrxMap } from "./tsrx-map.ts";

export function composeTsrxMap(
  filename: string,
  compiled: { code: string; map: string },
  stripped: { code: string; map: unknown },
) {
  const input = requireTsrxMap(compiled.map),
    original = input.sourcesContent?.[0];
  if (typeof original !== "string") throw new Error("[vize] TSRX native source content is absent");
  requireOriginalTsrxMap(input, filename, original);
  const output = requireTsrxMap(stripped.map);
  const composed = new sources.SourceMapSource(
    stripped.code,
    filename,
    JSON.stringify(output),
    compiled.code,
    compiled.map,
    true,
  ).map({ columns: true });
  return requireOriginalTsrxMap(composed, filename, original);
}
