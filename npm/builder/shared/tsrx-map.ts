/** Preserve original TSRX maps through a subsequent TypeScript transform. */
import type { SourceMapV3 } from "./mapped-module.ts";

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item: unknown) => typeof item === "string");
const contents = (value: unknown): value is (string | null)[] =>
  Array.isArray(value) && value.every((item: unknown) => item === null || typeof item === "string");

/** Requested maps are operational output: malformed or absent data is an error. */
export function requireTsrxMap(value: unknown): SourceMapV3 {
  const map: unknown = typeof value === "string" ? JSON.parse(value) : value;
  if (
    !object(map) ||
    map.version !== 3 ||
    !strings(map.sources) ||
    !strings(map.names) ||
    typeof map.mappings !== "string" ||
    (map.file !== undefined && typeof map.file !== "string") ||
    (map.sourcesContent !== undefined &&
      (!contents(map.sourcesContent) || map.sourcesContent.length !== map.sources.length))
  ) {
    throw new Error("[vize] TSRX compilation did not return a valid requested source map");
  }
  return {
    ...map,
    version: 3,
    sources: map.sources,
    names: map.names,
    mappings: map.mappings,
    ...(typeof map.file === "string" ? { file: map.file } : {}),
    ...(contents(map.sourcesContent) ? { sourcesContent: map.sourcesContent } : {}),
  };
}

export function requireOriginalTsrxMap(value: unknown, filename: string, source: string) {
  const map = requireTsrxMap(value);
  if (
    map.sources.length !== 1 ||
    map.sources[0] !== filename ||
    map.sourcesContent?.length !== 1 ||
    map.sourcesContent[0] !== source
  ) {
    throw new Error("[vize] TSRX source map lost the complete original source");
  }
  return { ...map, file: map.file ?? filename, sourcesContent: [source] };
}
