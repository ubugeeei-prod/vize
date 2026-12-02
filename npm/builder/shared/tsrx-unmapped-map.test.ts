/** All-unmapped controls use installed OXC and synthetic known native assembly. */
import assert from "node:assert/strict";
import sources from "webpack-sources";
import { test } from "node:test";
import { encode } from "@jridgewell/sourcemap-codec";
import { composeTsrxMap } from "./tsrx-map-compose.ts";
import { readTsrxMapMappings, requireTsrxMap } from "./tsrx-map.ts";
import { stripTypeScript } from "../unplugin/src/strip-types.ts";

const filename = "/src/OnlyTypes.tsrx";
const makeMap = (source: string, mappings: string) => ({
  version: 3,
  sources: [filename],
  sourcesContent: [source],
  names: [],
  mappings,
});
function assertNeutral(code: string, value: unknown, original: string, mappings?: string) {
  const map = requireTsrxMap(value, code);
  assert.deepEqual(map.sources, [filename]);
  assert.deepEqual(map.sourcesContent, [original]);
  assert.deepEqual(map.names, []);
  assert.ok(
    readTsrxMapMappings(map, code).every((line) => line.every((segment) => segment.length === 1)),
  );
  if (mappings !== undefined) assert.equal(map.mappings, mappings);
  // Independently consume generated-only segments without a second codec decode.
  new sources.SourceMapSource(code, filename, JSON.stringify(map)).streamChunks(
    { columns: true },
    (_chunk, _line, _column, sourceIndex) => assert.equal(sourceIndex, -1),
    () => {},
    () => {},
  );
}

for (const [name, original, expected] of [
  ["type-only", "type Only = { x: string };\n", "export {};\n"],
  ["empty", "", "export {};\n"],
  ["comment", "// é日本😀\r\n", "export {};\n// é日本😀\n"],
  ["interface", "interface Only { x: string }\n", "export {};\n"],
]) {
  test(`actual OXC strip accepts ${name} native assembly with no invented anchors`, async () => {
    const compiled = {
      code: 'import { defineComponent as _defineComponent } from "vue";\n' + original,
      map: JSON.stringify(makeMap(original, original ? ";AAAA" : "")),
    };
    const stripped = await stripTypeScript(filename, compiled.code, true);
    assert.equal(stripped.code, expected);
    assert.equal(requireTsrxMap(stripped.map, stripped.code).mappings, "");
    assertNeutral(stripped.code, composeTsrxMap(filename, compiled, stripped), original, "");
  });
}

for (const code of ["", "// é日本😀\r\n", "const scaffold = 1;\n"]) {
  test(`actual OXC strip accepts wholly unmapped inner map for ${JSON.stringify(code)}`, async () => {
    const compiled = { code, map: JSON.stringify(makeMap("", "")) };
    const stripped = await stripTypeScript(filename, code, true);
    assertNeutral(stripped.code, composeTsrxMap(filename, compiled, stripped), "");
  });
}

for (const mappings of ["", "A,K;A", "AAAA,KAAK;A"]) {
  test(`neutral composition retains generated-only outer boundaries ${JSON.stringify(mappings)}`, () => {
    const compiled = { code: "scaffold\n", map: JSON.stringify(makeMap("", "A")) };
    const stripped = { code: "output\n", map: makeMap(compiled.code, mappings) };
    assertNeutral(
      stripped.code,
      composeTsrxMap(filename, compiled, stripped),
      "",
      mappings === "AAAA,KAAK;A" ? "A,K;A" : mappings,
    );
  });
}

test("removed original segments cannot map retained scaffolding on an earlier line", () => {
  const original = "type Only = string;\n";
  const compiled = {
    code: "scaffold\n" + original,
    map: JSON.stringify(makeMap(original, ";AAAA")),
  };
  const stripped = { code: "scaffold;\n", map: makeMap(compiled.code, "AAAA,QAAQ") };
  assertNeutral(stripped.code, composeTsrxMap(filename, compiled, stripped), original, "A,Q");
});

test("one-field inner segment terminates authored coverage on the same line", () => {
  const original = "value";
  const compiled = {
    code: "value scaffold",
    map: JSON.stringify(makeMap(original, encode([[[0, 0, 0, 0], [5]]]))),
  };
  const stripped = { code: "scaffold", map: makeMap(compiled.code, encode([[[0, 0, 0, 6]]])) };
  assertNeutral(stripped.code, composeTsrxMap(filename, compiled, stripped), original, "A");
});

test("a later authored segment at a duplicate column prevents neutralization", () => {
  const original = "value";
  const compiled = {
    code: "value",
    map: JSON.stringify(makeMap(original, encode([[[0], [0, 0, 0, 0]]]))),
  };
  const stripped = { code: "value", map: makeMap(compiled.code, "AAAA") };
  const result = composeTsrxMap(filename, compiled, stripped);
  assert.equal(result.mappings, "AAAA");
});

test("an actual null from the composer is still refused when authored provenance is reachable", () => {
  const compiled = { code: "value", map: JSON.stringify(makeMap("value", "AAAA")) };
  assert.throws(() =>
    composeTsrxMap(filename, compiled, { code: "", map: makeMap(compiled.code, "AAAA") }),
  );
});

for (const corrupt of [
  { mappings: "!" },
  { mappings: "ACAA" },
  { mappings: "AAAAA" },
  { sources: ["/src/Foreign.tsrx"] },
  { sourcesContent: ["FOREIGN INTERMEDIATE BYTES"] },
]) {
  test(`neutral proof still refuses malformed or foreign outer map ${JSON.stringify(corrupt)}`, () => {
    const compiled = { code: "scaffold", map: JSON.stringify(makeMap("", "")) };
    assert.throws(() =>
      composeTsrxMap(filename, compiled, {
        code: "output",
        map: { ...makeMap(compiled.code, ""), ...corrupt },
      }),
    );
  });
}

for (const mappings of ["!", "ACAA", "AAAAA", "AAAC"]) {
  test(`an empty outer map cannot bypass malformed inner provenance ${JSON.stringify(mappings)}`, () => {
    const compiled = { code: "scaffold", map: JSON.stringify(makeMap("", mappings)) };
    assert.throws(() =>
      composeTsrxMap(filename, compiled, { code: "output", map: makeMap(compiled.code, "") }),
    );
  });
}

test("same-line scaffolding before the first authored segment stays unmapped", () => {
  const compiled = {
    code: "prefix value",
    map: JSON.stringify(makeMap("value", encode([[[7, 0, 0, 0]]]))),
  };
  const stripped = { code: "prefix", map: makeMap(compiled.code, "AAAA") };
  assertNeutral(stripped.code, composeTsrxMap(filename, compiled, stripped), "value", "A");
});

test("the last duplicate inner segment can explicitly clear authored coverage", () => {
  const compiled = {
    code: "value",
    map: JSON.stringify(makeMap("value", encode([[[0, 0, 0, 0], [0]]]))),
  };
  const stripped = { code: "value", map: makeMap(compiled.code, "AAAA") };
  assertNeutral(stripped.code, composeTsrxMap(filename, compiled, stripped), "value", "A");
});
