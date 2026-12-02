/** Adapter controls only; real native original-source oracles run separately. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { compileTsrxModule, type TsrxCompileOptions } from "./tsrx.ts";
import { composeTsrxMap } from "./tsrx-map-compose.ts";
import { requireTsrxMap } from "./tsrx-map.ts";
import { stripTypeScript } from "../unplugin/src/strip-types.ts";
import { SourceMap } from "node:module";
import { spawnSync } from "node:child_process";
import { encode } from "@jridgewell/sourcemap-codec";

const filename = "/src/日本-é-😀.tsrx";
const source = "// original\r\né😀value\r\n";
const originalMap = {
  version: 3,
  file: filename,
  sources: [filename],
  sourcesContent: [source],
  names: [],
  mappings: ";AACG",
};
const original = JSON.stringify(originalMap);

test("no-map compilation preserves code and does not request or decode a map", () => {
  let observed: TsrxCompileOptions | undefined;
  const compiled = compileTsrxModule(
    (_source, options) => {
      observed = options;
      return { code: "unchanged", errors: [], map: "not requested JSON" };
    },
    filename,
    source,
    { sourceMap: false },
  );
  assert.equal(observed?.sourceMap, false);
  assert.deepEqual(compiled, { code: "unchanged", map: null });
});

test("requested map forwards exact native JSON and complete Unicode/CRLF source", () => {
  let observed: TsrxCompileOptions | undefined;
  const compiled = compileTsrxModule(
    (_source, options) => {
      observed = options;
      return { code: "// wrapper\r\nvalue\r\n", errors: [], map: original };
    },
    filename,
    source,
    { sourceMap: true },
  );
  assert.equal(observed?.sourceMap, true);
  assert.deepEqual(compiled, { code: "// wrapper\r\nvalue\r\n", map: original });
});

for (const [name, map] of Object.entries({
  missing: undefined,
  null: null,
  malformed: "{",
  truncated: JSON.stringify({ version: 3, sources: [filename], names: [], mappings: "" }),
  foreign: original.replaceAll(filename, "/src/Foreign.tsrx"),
  lostCrlf: original.replaceAll("\\r\\n", "\\n"),
})) {
  test(`requested map refuses ${name} data instead of dropping it`, () => {
    assert.throws(() =>
      compileTsrxModule(() => ({ code: "unchanged", errors: [], map }), filename, source, {
        sourceMap: true,
      }),
    );
  });
}

test("subsequent transform composes through the intermediate module to original UTF-16 column", () => {
  const compiled = { code: "// wrapper\r\nvalue\r\n", map: original };
  const stripped = {
    code: "const value = 1;\n",
    map: JSON.stringify({
      version: 3,
      sources: [filename],
      sourcesContent: [compiled.code],
      names: [],
      mappings: "MACA",
    }),
  };
  const composed = composeTsrxMap(filename, compiled, stripped);
  assert.deepEqual(composed.sources, [filename]);
  assert.deepEqual(composed.sourcesContent, [source]);
  // M: generated UTF-16 column6; A: source0; C: source line1; G: source column3
  // (é is one unit and 😀 two). The intermediate module is not exposed.
  assert.equal(composed.mappings, "MACG");
});

for (const [name, mappings] of Object.entries({
  invalidCharacter: "!",
  sourceIndex: "ACAA",
  nameIndex: "AAAAA",
  unterminated: "g",
  overflow: "ggggggE",
  descending: "CAAA,DAAA",
  shortSegment: "AA",
  longSegment: "AAAAAA",
  leadingComma: ",AAAA",
  trailingComma: "AAAA,",
  emptySegment: "AAAA,,AAAA",
  negativeOriginalLine: "AADA",
  negativeOriginalColumn: "AAAD",
  originalLine: "AAGA",
  originalColumn: "AACa",
  generatedColumn: "UAAA",
  generatedLine: ";;;AAAA",
})) {
  test(`decoded map boundary refuses ${name}`, () => {
    const map = JSON.stringify({ ...originalMap, mappings });
    assert.throws(() => requireTsrxMap(map, "value\nvalue\n"));
    assert.throws(() =>
      compileTsrxModule(() => ({ code: "value\nvalue\n", errors: [], map }), filename, source, {
        sourceMap: true,
      }),
    );
  });
}

test("composition refuses a strip map with foreign intermediate bytes", () => {
  const compiled = { code: "// wrapper\r\nvalue\r\n", map: original };
  assert.throws(() =>
    composeTsrxMap(filename, compiled, {
      code: "const value = 1;\n",
      map: {
        version: 3,
        sources: [filename],
        sourcesContent: ["FOREIGN INTERMEDIATE BYTES"],
        names: [],
        mappings: "MACA",
      },
    }),
  );
});

for (const change of [
  { sources: ["/src/Foreign.tsrx"] },
  { sourceRoot: "/foreign" },
  { sourcesContent: null },
  { sections: [] },
]) {
  test(`composition authenticates the flat intermediate identity ${JSON.stringify(change)}`, () => {
    const compiled = { code: "// wrapper\r\nvalue\r\n", map: original };
    assert.throws(() =>
      composeTsrxMap(filename, compiled, {
        code: "value\n",
        map: {
          version: 3,
          sources: [filename],
          sourcesContent: [compiled.code],
          names: [],
          mappings: "AACA",
          ...change,
        },
      }),
    );
  });
}

test("flat maps preserve mapped and one-field unmapped segments at UTF-16/CRLF boundaries", () => {
  const code = "é日本😀value\r\n";
  const map = {
    version: 3,
    sources: [filename],
    sourcesContent: [code],
    names: ["value"],
    mappings: encode([[[0], [6, 0, 0, 6, 0], [11]], []]),
  };
  assert.deepEqual(requireTsrxMap(map, code), map);
  assert.throws(() => requireTsrxMap({ ...map, mappings: encode([[[12]]]) }, code));
  assert.throws(() => requireTsrxMap({ ...map, mappings: encode([[[0, 0, 0, 12]]]) }, code));
});

for (const ending of ["\n", "\r\n", "\r", "\u2028", "\u2029"]) {
  test(`real installed OXC strip composes exact Unicode source with ${JSON.stringify(ending)}`, async () => {
    const authored = `// é日本😀${ending}export const label: string = "é日本😀" + text;${ending}`;
    // Validate the real strip map directly for every JavaScript line terminator.
    const rawStrip = await stripTypeScript(filename, authored, true);
    assert.deepEqual(requireTsrxMap(rawStrip.map, rawStrip.code).sourcesContent, [authored]);
    // Native emitted code uses LF; independently anchor each column to the authored row.
    const lines = authored.split(/\r\n|[\n\r\u2028\u2029]/);
    const mappings = encode(
      lines.map((line, row) =>
        Array.from({ length: line.length + 1 }, (_, column): [number, number, number, number] => [
          column,
          0,
          row,
          column,
        ]),
      ),
    );
    const compiled = {
      code: lines.join("\n"),
      map: JSON.stringify({
        version: 3,
        sources: [filename],
        sourcesContent: [authored],
        names: [],
        mappings,
      }),
    };
    const stripped = await stripTypeScript(filename, compiled.code, true);
    const composed = composeTsrxMap(filename, compiled, stripped);
    assert.deepEqual(composed.sources, [filename]);
    assert.deepEqual(composed.sourcesContent, [authored]);
    const consumer = new SourceMap({
      ...composed,
      file: filename,
      sourceRoot: "",
      sourcesContent: [authored],
    });
    const generatedLine = stripped.code.split("\n")[1];
    const entry = consumer.findEntry(1, generatedLine.indexOf("text;"));
    assert.ok("originalSource" in entry);
    assert.equal(entry.originalSource, filename);
    assert.deepEqual([entry.originalLine, entry.originalColumn], [1, lines[1].indexOf("text;")]);
  });
}

test("map-disabled compilation leaves the codec unevaluated in a fresh process", () => {
  const script = `
    import assert from "node:assert/strict";
    import { createRequire } from "node:module";
    import { compileTsrxModule } from ${JSON.stringify(new URL("./tsrx.ts", import.meta.url).href)};
    const require = createRequire(${JSON.stringify(new URL("./tsrx-map.ts", import.meta.url).href)});
    const codec = require.resolve("@jridgewell/sourcemap-codec");
    assert.equal(require.cache[codec], undefined);
    const result = compileTsrxModule(() => ({ code: "exact output", errors: [], get map() { throw new Error("map accessed"); } }), "input.tsrx", "original", { sourceMap: false });
    assert.deepEqual(result, { code: "exact output", map: null });
    assert.equal(require.cache[codec], undefined);
  `;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
});
