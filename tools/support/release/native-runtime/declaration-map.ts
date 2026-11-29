import assert from "node:assert/strict";

export interface OriginalPosition {
  readonly source: string;
  readonly line: number;
  readonly column: number;
}

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function fields(segment: string): number[] {
  const result: number[] = [];
  let value = 0;
  let shift = 0;
  for (const character of segment) {
    const digit = alphabet.indexOf(character);
    assert(digit >= 0, "ordinary source-map VLQ required");
    value += (digit & 31) * 2 ** shift;
    assert(Number.isSafeInteger(value) && value <= 0x7fffffff);
    if (digit & 32) {
      shift += 5;
      assert(shift <= 30, "bounded source-map VLQ required");
    } else {
      result.push(value & 1 ? -Math.floor(value / 2) : Math.floor(value / 2));
      value = shift = 0;
    }
  }
  assert.equal(shift, 0, "complete source-map VLQ required");
  assert([1, 4, 5].includes(result.length), "one complete source-map segment required");
  return result;
}

/** Exact mapped starts only; no nearest-segment or column interpolation. */
export function declarationMap(
  contents: string,
  declarationFile: string,
  declarationLines: readonly string[],
  sourceFiles: ReadonlySet<string>,
): ReadonlyMap<string, OriginalPosition> {
  assert(Buffer.byteLength(contents) <= 1024 * 1024);
  const map = JSON.parse(contents) as {
    version: unknown;
    file: unknown;
    sourceRoot?: unknown;
    sections?: unknown;
    sources: unknown;
    names: unknown;
    mappings: unknown;
  };
  assert.equal(map.version, 3);
  assert.equal(map.file, declarationFile);
  assert(map.sourceRoot === undefined || map.sourceRoot === "");
  assert.equal(map.sections, undefined, "ordinary declaration map required");
  assert(Array.isArray(map.sources) && map.sources.every((source) => typeof source === "string"));
  assert(Array.isArray(map.names) && map.names.every((name) => typeof name === "string"));
  assert.equal(typeof map.mappings, "string");
  const sources = map.sources.map((source: string) => {
    assert(/^\.\.\/src\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.ts$/u.test(source));
    const file = source.slice(3);
    assert(sourceFiles.has(file), "every map source belongs to the authenticated SDK");
    return file;
  });
  assert.equal(
    new Set(sources).size,
    sources.length,
    "distinct authenticated map sources required",
  );
  const result = new Map<string, OriginalPosition>();
  const seen = new Set<string>();
  let source = 0;
  let line = 0;
  let column = 0;
  let name = 0;
  for (const [generatedLine, encoded] of (map.mappings as string).split(";").entries()) {
    let generatedColumn = 0;
    for (const segment of encoded.split(",")) {
      if (!segment) continue;
      const values = fields(segment);
      assert(values[0]! >= 0);
      generatedColumn += values[0]!;
      assert(generatedLine < declarationLines.length);
      assert(generatedColumn <= declarationLines[generatedLine]!.length);
      const key = `${generatedLine}:${generatedColumn}`;
      assert(!seen.has(key), "one exact segment per generated position required");
      seen.add(key);
      if (values.length === 1) continue;
      source += values[1]!;
      line += values[2]!;
      column += values[3]!;
      assert(source >= 0 && source < sources.length && line >= 0 && column >= 0);
      if (values.length === 5) {
        name += values[4]!;
        assert(name >= 0 && name < map.names.length);
      }
      result.set(key, { source: sources[source]!, line, column });
    }
  }
  return result;
}
