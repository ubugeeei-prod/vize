/** Independent complete native-key census for the two admitted output layouts. */
import assert from "node:assert/strict";
import {
  assertNativeSourceMapping,
  type NativeMappingIndex,
} from "./typecheck-native-mapping-index.ts";
export { nativeMappingIndex, assertNativeSourceMapping } from "./typecheck-native-mapping-index.ts";

import { assertNativeDomNameHelper } from "./typecheck-native-dom-helper-proof.ts";

const sharedType = 'Partial<__vize_dom_name<HTMLElementTagNameMap, "video">>';
const types = new Set([
  'Partial<(HTMLElementTagNameMap extends { "video": infer __E } ? __E : { [key: string]: unknown })>',
  sharedType,
]);

export function assertNativeNameProjection(
  text: string,
  spans: ReadonlySet<number>,
  ids: number[],
  mappings?: NativeMappingIndex,
  templateOffset = 0,
) {
  const declarations = [
    ...text.matchAll(
      /^[ \t]*(const|let) __vize_native_key_(\d+): (.+) = \{ "srcObject": undefined as never \};[ \t]*$/gm,
    ),
  ];
  const writes = [
    ...text.matchAll(
      /^[ \t]*__vize_native_key_(\d+) = \{ "srcObject": undefined as never \};[ \t]*$/gm,
    ),
  ];
  assert.equal(
    [...text.matchAll(/\b(?:const|let|var) __vize_native_key_\d+\b/g)].length,
    declarations.length,
    "unparsed native name declaration",
  );
  assert.equal(
    [...text.matchAll(/^[ \t]*__vize_native_key_\d+\s*=/gm)].length,
    writes.length,
    "unparsed native name write",
  );
  if (declarations.some((row) => row[3] === sharedType)) assertNativeDomNameHelper(text);
  const reused = declarations.some((row) => row[1] === "let");
  let nameIds: number[], readIds: number[];
  if (reused) {
    assert.equal(declarations.length, 1, "one explicit target for the fixed-video fixture");
    assert.equal(declarations[0]![1], "let");
    assert.equal(declarations[0]![3], sharedType, "reused name target was widened or changed");
    const first = Number(declarations[0]![2]);
    assert.equal(first, ids[0]);
    assert.equal(writes.length, ids.length - 1);
    for (const row of writes) {
      assert.equal(Number(row[1]), first, "write escaped its explicit DOM target");
      assert.ok(row.index > declarations[0]!.index, "write precedes its typed target");
    }
    assert.ok(mappings, "reused names require lossless source mapping tuples");
    nameIds = [...declarations, ...writes].map((row) => {
      const inner = row.index + row[0].lastIndexOf('"srcObject"') + 1;
      const owners = mappings.get(inner);
      assert.ok(owners?.length, "missing native key source owner");
      assert.equal(typeof owners[0]![2], "number");
      return Number(owners[0]![2]) - templateOffset;
    });
    readIds = [first];
  } else {
    assert.equal(writes.length, 0);
    for (const row of declarations)
      assert.ok(types.has(row[3]!), "name target was widened or changed");
    nameIds = declarations.map((row) => Number(row[2]));
    readIds = ids;
  }
  assert.deepEqual(nameIds, ids, "every authored name is checked once in order");
  const reads = [...text.matchAll(/^[ \t]*void __vize_native_key_(\d+);[ \t]*$/gm)];
  assert.deepEqual(
    reads.map((row) => Number(row[1])),
    readIds,
    "complete name reads",
  );
  for (const [index, row] of [...declarations, ...writes].entries()) {
    const at = row.index + row[0].lastIndexOf('"srcObject"');
    assert.ok(spans.has(at) && spans.has(at + 1), "unmapped native name");
    if (mappings) assertNativeSourceMapping(mappings, at + 1, templateOffset + ids[index]!, 9);
  }
}
