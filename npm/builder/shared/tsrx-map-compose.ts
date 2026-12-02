/** Loaded only by a map-enabled subsequent transform. */
import sources from "webpack-sources";
import { encode } from "@jridgewell/sourcemap-codec";
import { readTsrxMapMappings, requireOriginalTsrxMap, requireTsrxMap } from "./tsrx-map.ts";

export function composeTsrxMap(
  filename: string,
  compiled: { code: string; map: string },
  stripped: { code: string; map: unknown },
) {
  const input = requireTsrxMap(compiled.map, compiled.code),
    original = input.sourcesContent?.[0];
  if (typeof original !== "string") throw new Error("[vize] TSRX native source content is absent");
  requireOriginalTsrxMap(input, filename, original, compiled.code);
  const output = requireOriginalTsrxMap(stripped.map, filename, compiled.code, stripped.code);
  const inner = readTsrxMapMappings(input, compiled.code);
  const outer = readTsrxMapMappings(output, stripped.code);
  // Flat-map lookup uses the last segment at/before the column on the SAME line.
  // A one-field segment ends authored coverage; a missing segment supplies none.
  const reachesAuthored = outer.some((line) =>
    line.some((segment) => {
      if (segment.length === 1) return false;
      const candidates = inner[segment[2]] ?? [];
      let low = 0,
        high = candidates.length;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (candidates[middle][0] <= segment[3]) low = middle + 1;
        else high = middle;
      }
      return low > 0 && candidates[low - 1].length > 1;
    }),
  );
  if (!reachesAuthored) {
    // Proven neutral composition, even if other inner authored spans were erased.
    // Preserve generated-only boundaries without inventing source/name anchors.
    const neutral = {
      version: 3,
      file: filename,
      sources: [filename],
      sourcesContent: [original],
      names: [],
      mappings: encode(outer.map((line) => line.map((segment): [number] => [segment[0]]))),
    };
    return requireOriginalTsrxMap(neutral, filename, original, stripped.code);
  }
  const composed = new sources.SourceMapSource(
    stripped.code,
    filename,
    JSON.stringify(output),
    compiled.code,
    compiled.map,
    true,
  ).map({ columns: true });
  return requireOriginalTsrxMap(composed, filename, original, stripped.code);
}
