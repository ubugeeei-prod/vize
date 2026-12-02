/** Preserve original TSRX maps through a subsequent TypeScript transform. */
import { createRequire } from "node:module";
import type { SourceMapV3 } from "./mapped-module.ts";

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item: unknown) => typeof item === "string");
const contents = (value: unknown): value is (string | null)[] =>
  Array.isArray(value) && value.every((item: unknown) => item === null || typeof item === "string");
const array = (value: unknown): value is unknown[] => Array.isArray(value);
function invalid(): never {
  throw new Error("[vize] TSRX compilation did not return a valid requested source map");
}
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The pinned codec is permissive and sorts descending columns: check its input first. */
function validateVlq(mappings: string): void {
  let offset = 0;
  while (offset < mappings.length) {
    if (mappings[offset] === ";") {
      offset++;
      continue;
    }
    let fields = 0;
    while (offset < mappings.length && !",;".includes(mappings[offset])) {
      let value = 0;
      let shift = 0;
      let digit: number;
      do {
        digit = alphabet.indexOf(mappings[offset++] ?? "!");
        if (digit < 0 || shift > 30) invalid();
        value += (digit & 31) * 2 ** shift;
        if (!Number.isSafeInteger(value) || value > 0xffff_ffff) invalid();
        shift += 5;
      } while (digit & 32);
      // A generated-column delta cannot move backwards, including VLQ's INT_MIN.
      if (fields === 0 && value % 2 !== 0) invalid();
      fields++;
    }
    if (fields !== 1 && fields !== 4 && fields !== 5) invalid();
    if (mappings[offset] === ",") {
      offset++;
      if (offset === mappings.length || ",;".includes(mappings[offset])) invalid();
    }
  }
}

/** Columns count UTF-16 code units, excluding OXC/JavaScript line terminators. */
function lineLengths(code: string): number[] {
  return code.split(/\r\n|[\n\r\u2028\u2029]/).map((line) => line.length);
}

/** Decode only after encoded preflight, returning the range-checked flat segments. */
export function readTsrxMapMappings(map: SourceMapV3, generatedCode?: string): number[][][] {
  validateVlq(map.mappings);
  // Keep the synchronous native API and avoid evaluating the codec on the no-map path.
  const require = createRequire(typeof __filename === "string" ? __filename : import.meta.url);
  const codec: unknown = require("@jridgewell/sourcemap-codec");
  if (!object(codec) || typeof codec.decode !== "function") invalid();
  const decoded: unknown = codec.decode(map.mappings);
  if (!array(decoded)) invalid();
  const generated = generatedCode === undefined ? undefined : lineLengths(generatedCode);
  const originals = map.sourcesContent?.map((content) =>
    content === null ? undefined : lineLengths(content),
  );
  if (generated && decoded.length > generated.length) invalid();
  const checked: number[][][] = [];
  for (const [line, segments] of decoded.entries()) {
    if (!array(segments)) invalid();
    const checkedLine: number[][] = [];
    let previous = -1;
    for (const segment of segments) {
      if (
        !array(segment) ||
        ![1, 4, 5].includes(segment.length) ||
        !segment.every(
          (value): value is number =>
            typeof value === "number" && Number.isSafeInteger(value) && value >= 0,
        ) ||
        segment[0] < previous ||
        (generated && segment[0] > generated[line])
      )
        invalid();
      checkedLine.push(segment);
      previous = segment[0];
      if (segment.length === 1) continue; // Legitimate generated-only/unmapped segment.
      if (segment[1] >= map.sources.length) invalid();
      const original = originals?.[segment[1]];
      if (original && (segment[2] >= original.length || segment[3] > original[segment[2]]))
        invalid();
      if (segment.length === 5 && segment[4] >= map.names.length) invalid();
    }
    checked.push(checkedLine);
  }
  return checked;
}

/** Requested flat maps are operational output: malformed or absent data is an error. */
export function requireTsrxMap(value: unknown, generatedCode?: string): SourceMapV3 {
  const map: unknown = typeof value === "string" ? JSON.parse(value) : value;
  if (
    !object(map) ||
    map.version !== 3 ||
    map.sections !== undefined ||
    !strings(map.sources) ||
    !strings(map.names) ||
    typeof map.mappings !== "string" ||
    (map.sourceRoot !== undefined && typeof map.sourceRoot !== "string") ||
    (map.file !== undefined && typeof map.file !== "string") ||
    (map.sourcesContent !== undefined &&
      (!contents(map.sourcesContent) || map.sourcesContent.length !== map.sources.length))
  )
    invalid();
  const result = {
    ...map,
    version: 3,
    sources: map.sources,
    names: map.names,
    mappings: map.mappings,
    ...(typeof map.file === "string" ? { file: map.file } : {}),
    ...(contents(map.sourcesContent) ? { sourcesContent: map.sourcesContent } : {}),
  };
  readTsrxMapMappings(result, generatedCode);
  return result;
}

export function requireOriginalTsrxMap(
  value: unknown,
  filename: string,
  source: string,
  generatedCode?: string,
) {
  const map = requireTsrxMap(value, generatedCode);
  if (
    map.sources.length !== 1 ||
    map.sources[0] !== filename ||
    ("sourceRoot" in map && map.sourceRoot !== "") ||
    map.sourcesContent?.length !== 1 ||
    map.sourcesContent[0] !== source
  ) {
    throw new Error("[vize] TSRX source map lost the complete original source");
  }
  return { ...map, file: map.file ?? filename, sourcesContent: [source] };
}
