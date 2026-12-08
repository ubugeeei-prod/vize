/** Complete-record approval for the optional reactive props-destructure API. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { isDeepStrictEqual } from "node:util";

type Declaration = Record<string, unknown>;
interface Transition {
  base: Declaration;
  head: Declaration;
}
const { transitions } = JSON.parse(
  fs.readFileSync(new URL("./imported-props-declarations.json", import.meta.url), "utf8"),
) as { transitions: Transition[] };
const message = "the complete generated JavaScript declarations must remain unchanged";

export function assertDeclarationInventory(
  head: Declaration[] | undefined,
  base: Declaration[] | undefined,
): void {
  // Preserve the original equality path, including inventories that already
  // contain the added API. No record, field or documentation is normalized.
  if (isDeepStrictEqual(head, base)) {
    assert.deepEqual(head, base, message);
    return;
  }
  assert(base && head, "both complete generated declaration inventories are required");
  const matched = transitions.map(() => 0);
  const expected = base.map((record) => {
    const index = transitions.findIndex((transition) => isDeepStrictEqual(record, transition.base));
    if (index === -1) return record;
    matched[index]!++;
    return transitions[index]!.head;
  });
  // The approved transition requires each full before-record exactly once and
  // both full after-records. Every other complete record remains in the comparison.
  assert.deepEqual(matched, [1, 1], "require both exact approved declaration transitions once");
  assert.deepEqual(head, expected, message);
}
