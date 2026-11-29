/** Analytical census of explicit DOM value constraints, including bounded reuse. */
import assert from "node:assert/strict";
import {
  assertNativeSourceMapping,
  type NativeMappingIndex,
} from "./typecheck-native-mapping-index.ts";

import { assertNativeDomValueHelper } from "./typecheck-native-dom-helper-proof.ts";

const types = new Set([
  '(HTMLElementTagNameMap extends { "video": infer __E } ? "srcObject" extends keyof __E ? __E["srcObject"] : unknown : unknown)',
  '$DomElementProp<HTMLElementTagNameMap, "video", "srcObject">',
]);

export function assertNativeValueProjection(
  text: string,
  spans: ReadonlySet<number>,
  ids: number[],
  mappings?: NativeMappingIndex,
  templateOffset = 0,
  sdkGlobals?: string,
) {
  const declarations = [
    ...text.matchAll(
      /^[ \t]*(const|let) __vize_native_prop_check_(\d+): (.+) = \(null\);[ \t]*$/gm,
    ),
  ];
  const writes = [...text.matchAll(/^[ \t]*__vize_native_prop_check_(\d+) = \(null\);[ \t]*$/gm)];
  assert.equal(
    [...text.matchAll(/\b(?:const|let|var) __vize_native_prop_check_\d+\b/g)].length,
    declarations.length,
    "unparsed native value declaration",
  );
  assert.equal(
    [...text.matchAll(/^[ \t]*__vize_native_prop_check_\d+\s*=/gm)].length,
    writes.length,
    "unparsed native value write",
  );
  for (const row of declarations)
    assert.ok(types.has(row[3]!), "value target was widened or changed");
  if (declarations.some((row) => row[3]!.startsWith("$DomElementProp<")))
    assertNativeDomValueHelper(text, sdkGlobals);
  const reused = declarations.some((row) => row[1] === "let");
  const rows = [...declarations, ...writes].sort((a, b) => a.index - b.index);
  assert.equal(rows.length, ids.length, "every authored value is checked once");
  let readIds: number[];
  const readBounds: Array<[number, number]> = [];
  if (reused) {
    assert.ok(ids.length >= 512 && mappings, "bounded value reuse requires full source ownership");
    assert.ok(declarations.every((row) => row[1] === "let"));
    assert.equal(declarations.length, Math.ceil(ids.length / 64));
    const bodies = [
      ...text.matchAll(
        /^[ \t]*void \(\(\) => \{\n((?:[ \t]*(?:let __vize_native_prop_check_\d+: .+ = \(null\);|__vize_native_prop_check_\d+ = \(null\);|__vize_native_prop_check_\d+;)[ \t]*\n)+)[ \t]*\}\);/gm,
      ),
    ];
    assert.equal(bodies.length, declarations.length, "complete isolated value bodies");
    readIds = [];
    for (const [index, body] of bodies.entries()) {
      const first = index * 64;
      const declaration = declarations[index]!;
      const id = ids[first]!;
      readIds.push(id);
      readBounds.push([declaration.index + declaration[0].length, body.index + body[0].length]);
      assert.equal(Number(declaration[2]), id, "explicit target belongs to this chunk");
      const chunk = rows.slice(first, first + 64);
      assert.equal(chunk[0], declaration, "chunk starts at its typed target");
      for (const row of chunk) {
        assert.ok(
          row.index >= body.index && row.index + row[0].length <= body.index + body[0].length,
          "value escaped its isolated body",
        );
        assert.equal(
          Number(row === declaration ? row[2] : row[1]),
          id,
          "write escaped its explicit target",
        );
      }
    }
  } else {
    assert.equal(writes.length, 0);
    assert.deepEqual(
      declarations.map((row) => Number(row[2])),
      ids,
      "complete authored value order",
    );
    readIds = ids;
  }
  const reads = [
    ...text.matchAll(/^[ \t]*(?:void )?__vize_native_prop_check_(\d+);(?: \/\/ VBind)?[ \t]*$/gm),
  ];
  assert.deepEqual(
    reads.map((row) => Number(row[1])),
    readIds,
    "complete retained value reads",
  );
  if (reused)
    for (const [index, read] of reads.entries()) {
      const [start, end] = readBounds[index]!;
      assert.ok(
        read.index >= start && read.index + read[0].length < end,
        "retained value read escaped its typed body",
      );
    }
  for (const [index, row] of rows.entries()) {
    const at = row.index + row[0].lastIndexOf("null");
    assert.ok(spans.has(at), "unmapped native value");
    if (mappings) assertNativeSourceMapping(mappings, at, templateOffset + ids[index]!, 4);
  }
}
