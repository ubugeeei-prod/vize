/** Lossless tuple ownership, independent of generated variable names/comments. */
import assert from "node:assert/strict";

export type NativeMappingIndex = ReadonlyMap<number, readonly (readonly unknown[])[]>;

export function nativeMappingIndex(
  rows?: readonly (readonly unknown[])[],
): NativeMappingIndex | undefined {
  if (rows === undefined) return undefined;
  assert.ok(Array.isArray(rows), "full source mapping tuples required");
  const index = new Map<number, (readonly unknown[])[]>();
  for (const row of rows) {
    assert.ok(Array.isArray(row) && row.length >= 4);
    const start = row[0];
    assert.ok(typeof start === "number" && Number.isSafeInteger(start) && start >= 0);
    index.set(start, [...(index.get(start) ?? []), row]);
  }
  return index;
}

export function assertNativeSourceMapping(
  index: NativeMappingIndex,
  generated: number,
  source: number,
  length: number,
): void {
  const rows = index.get(generated);
  assert.ok(rows?.length, "missing source owner");
  for (const row of rows) {
    assert.deepEqual(
      row.slice(0, 4),
      [generated, length, source, length],
      "changed or ambiguous source owner",
    );
    assert.equal(row[4], 0, "authored key/value requires an offset-copy mapping");
  }
}
