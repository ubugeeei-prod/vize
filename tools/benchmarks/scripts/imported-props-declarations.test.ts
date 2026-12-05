import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { assertDeclarationInventory } from "./imported-props-declarations.ts";

type Declaration = Record<string, unknown>;
const fixture = JSON.parse(
  fs.readFileSync(new URL("./imported-props-declarations.json", import.meta.url), "utf8"),
) as { transitions: { base: Declaration; head: Declaration }[] };

function inventories(): { base: Declaration[]; head: Declaration[] } {
  const unchanged = Array.from({ length: 240 }, (_, index) => ({
    kind: "interface",
    name: `Unchanged${index}`,
    js_doc: "/** Retain this documentation. */\n",
    def: "value?: string\ncount: number",
  }));
  return {
    base: structuredClone([...fixture.transitions.map((entry) => entry.base), ...unchanged]),
    head: structuredClone([...fixture.transitions.map((entry) => entry.head), ...unchanged]),
  };
}

await test("the two complete approved before and after records remain pinned to the failed report", () => {
  assert.equal(fixture.transitions.length, 2);
  assert.equal(
    createHash("sha256").update(JSON.stringify(fixture.transitions)).digest("hex"),
    "1eae5e045845a9d25762eb56e7ca666d02ba1415e3d1f35c21258c353dc4b8bf",
  );
});

await test("complete declaration inventories allow equality and only the pinned API addition", () => {
  const { base, head } = inventories();
  const retained = structuredClone({ base, head });
  assertDeclarationInventory(base, structuredClone(base));
  assertDeclarationInventory(head, structuredClone(head));
  assertDeclarationInventory(head, base);
  assert.deepEqual({ base, head }, retained, "validation must not modify either inventory");
});

await test("the API approval rejects changes in every part of either complete record", () => {
  for (const side of ["base", "head"] as const) {
    for (const index of [0, 1]) {
      for (const field of ["kind", "name", "js_doc", "def", "unexpected"]) {
        const pair = inventories();
        const record = pair[side][index]!;
        record[field] = `${String(record[field])} tampered`;
        assert.throws(
          () => assertDeclarationInventory(pair.head, pair.base),
          `${side} ${index} ${field}`,
        );
      }
      const pair = inventories();
      delete pair[side][index]!.js_doc;
      assert.throws(() => assertDeclarationInventory(pair.head, pair.base));
    }
  }
});

await test("the API approval rejects unrelated fields, docs, records and inventory removals", () => {
  for (const side of ["base", "head"] as const) {
    for (const mutate of [
      (records: Declaration[]) => {
        records[2]!.def = (records[2]!.def as string) + "\nextra?: boolean";
      },
      (records: Declaration[]) => {
        records[2]!.def = "count: number";
      },
      (records: Declaration[]) => {
        records[2]!.js_doc = "changed docs";
      },
      (records: Declaration[]) => {
        records[2]!.extra = true;
      },
      (records: Declaration[]) => {
        delete records[2]!.js_doc;
      },
      (records: Declaration[]) => {
        records.pop();
      },
      (records: Declaration[]) => {
        records.push({ kind: "interface", name: "Extra", def: "" });
      },
    ]) {
      const pair = inventories();
      mutate(pair[side]);
      assert.throws(() => assertDeclarationInventory(pair.head, pair.base));
    }
  }
});

await test("the API approval rejects partial, reversed, duplicated and missing transitions", () => {
  const { base, head } = inventories();
  assert.throws(() => assertDeclarationInventory(base, head));
  assert.throws(() => assertDeclarationInventory(undefined, base));
  assert.throws(() => assertDeclarationInventory(head, undefined));
  for (const index of [0, 1]) {
    const partial = structuredClone(head);
    partial[index] = structuredClone(base[index]!);
    assert.throws(() => assertDeclarationInventory(partial, base));
    for (const side of ["base", "head"] as const) {
      const missing = inventories();
      missing[side].splice(index, 1);
      assert.throws(() => assertDeclarationInventory(missing.head, missing.base));
      const duplicate = inventories();
      duplicate[side].push(structuredClone(duplicate[side][index]!));
      assert.throws(() => assertDeclarationInventory(duplicate.head, duplicate.base));
    }
  }
});
