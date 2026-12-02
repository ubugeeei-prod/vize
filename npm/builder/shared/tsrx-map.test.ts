/** Adapter controls only; real native original-source oracles run separately. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { compileTsrxModule, type TsrxCompileOptions } from "./tsrx.ts";
import { composeTsrxMap } from "./tsrx-map-compose.ts";

const filename = "/src/日本-é-😀.tsrx";
const source = "// original\r\né😀value\r\n";
const original = JSON.stringify({
  version: 3,
  file: filename,
  sources: [filename],
  sourcesContent: [source],
  names: [],
  mappings: ";AACG",
});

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
      return { code: "unchanged", errors: [], map: original };
    },
    filename,
    source,
    { sourceMap: true },
  );
  assert.equal(observed?.sourceMap, true);
  assert.deepEqual(compiled, { code: "unchanged", map: original });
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
