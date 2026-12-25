import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import { assertDeclarationInventory } from "./imported-props-declarations.ts";

type Declaration = Record<string, unknown>;
interface Approval {
  transitions: { base: Declaration; head: Declaration }[];
  added: Declaration[];
}
const read = (file: string) =>
  JSON.parse(fs.readFileSync(new URL(file, import.meta.url), "utf8")) as Approval;
const approval = read("./imported-props-jsx-declarations.json");

/** The changed record, then the added one in the head, then what stays. */
function inventories(): { base: Declaration[]; head: Declaration[] } {
  const unchanged = Array.from({ length: 249 }, (_, index) => ({
    kind: "interface",
    name: `Unchanged${index}`,
    js_doc: "",
    def: "count: number",
  }));
  return {
    base: structuredClone([approval.transitions[0]!.base, ...unchanged]),
    head: structuredClone([approval.transitions[0]!.head, ...approval.added, ...unchanged]),
  };
}
const refused = (mutate: (pair: ReturnType<typeof inventories>) => void) => {
  const pair = inventories();
  mutate(pair);
  assert.throws(() => assertDeclarationInventory(pair.head, pair.base));
};

await test("the complete records of the JSX error places remain pinned", () => {
  assert.deepEqual(
    [approval.transitions.length, approval.added.map((record) => record.name)],
    [1, ["JsxErrorDetailNapi"]],
  );
  assert.equal(
    createHash("sha256")
      .update(JSON.stringify([approval.transitions, approval.added]))
      .digest("hex"),
    "37e36ce7946e82bddf4df612b791b99d147509d139a04d75a33c7cac58a35334",
  );
});

await test("the JSX error places are one addition, and equal inventories still pass", () => {
  const { base, head } = inventories();
  assertDeclarationInventory(head, base);
  assertDeclarationInventory(base, structuredClone(base));
  assertDeclarationInventory(head, structuredClone(head));
  assert.throws(() => assertDeclarationInventory(base, head));
});

await test("any other change beside the JSX error places is refused", () => {
  for (const side of ["base", "head"] as const) {
    for (const index of [0, 1, 2])
      for (const field of ["kind", "name", "js_doc", "def", "unexpected"])
        refused((pair) => {
          const record = pair[side][index]!;
          record[field] = `${String(record[field])} tampered`;
        });
    refused((pair) => pair[side].pop());
    refused((pair) => pair[side].push({ kind: "interface", name: "Extra", def: "" }));
    refused((pair) => pair[side].push(structuredClone(pair[side][0]!)));
    refused((pair) => pair[side].push(structuredClone(approval.added[0]!)));
  }
  refused((pair) => pair.head.splice(1, 1));
  refused((pair) => (pair.head[0] = structuredClone(pair.base[0]!)));
});

await test("two approvals are never combined", () => {
  const other = read("./imported-props-declarations.json").transitions;
  const { base, head } = inventories();
  base.push(...other.map((transition) => transition.base));
  assert.throws(() =>
    assertDeclarationInventory([...head, ...other.map((transition) => transition.head)], base),
  );
  // Beside an unchanged older record, the addition alone is still accepted.
  const settled = other.map((transition) => transition.head);
  assertDeclarationInventory([...head, ...settled], [...inventories().base, ...settled]);
});
