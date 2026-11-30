// Preserve the original full oracle; only input value attributes are refined.
import assert from "node:assert/strict";

export const keyedCases = [
  "component",
  "element",
  "stable",
  "nested-attrs",
  "root-attrs",
  "if-attrs",
  "nested-if-attrs",
];

interface MountedStep {
  readonly tree: readonly {
    readonly children: readonly {
      readonly tag: string;
      readonly attributes: { value?: string };
    }[];
  }[];
}

export function keyedExpectations(originals: ReadonlyMap<string, string>) {
  const parsed = (name: string) => JSON.parse(originals.get(name)!) as MountedStep[];
  const expected = Object.fromEntries(
    keyedCases.map((name) => [name, parsed(`${name}.expected.json`)]),
  );
  const current = parsed("element.expected-current.json");
  const original = structuredClone(current);
  for (const [index, label] of ["first", "first", "first", "second"].entries()) {
    const input = original[index].tree[0].children[2];
    assert.equal(input.tag, "input");
    assert.deepEqual(input.attributes, { value: label });
    delete (input.attributes as { value?: string }).value;
  }
  assert.deepEqual(original, expected.element);
  expected.element = current;
  return expected;
}
