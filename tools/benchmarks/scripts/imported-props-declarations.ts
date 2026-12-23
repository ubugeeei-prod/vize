/** Complete-record approvals for the additions to the generated declarations. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { isDeepStrictEqual } from "node:util";

type Declaration = Record<string, unknown>;
interface Approval {
  transitions: { base: Declaration; head: Declaration }[];
  /** Records that the base must not have and the head must have once. */
  added?: Declaration[];
}
/** The reactive props-destructure API, then the places of JSX errors. */
const approvals = ["imported-props-declarations.json", "imported-props-jsx-declarations.json"].map(
  (file) => JSON.parse(fs.readFileSync(new URL(file, import.meta.url), "utf8")) as Approval,
);
const message = "the complete generated JavaScript declarations must remain unchanged";

const occurrences = (records: Declaration[], wanted: Declaration) =>
  records.filter((record) => isDeepStrictEqual(record, wanted)).length;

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
  // One approval covers the whole difference; two are never combined.
  const approval = approvals.find(({ transitions }) =>
    transitions.some((transition) => occurrences(base, transition.base) > 0),
  );
  assert(approval, message);
  const { transitions, added = [] } = approval;
  const matched = transitions.map(() => 0);
  const expected = base.map((record) => {
    const index = transitions.findIndex((transition) => isDeepStrictEqual(record, transition.base));
    if (index === -1) return record;
    matched[index]!++;
    return transitions[index]!.head;
  });
  // The approved transition requires each full before-record exactly once and
  // every full after-record. Every other complete record remains in the comparison.
  assert.deepEqual(
    matched,
    transitions.map(() => 1),
    "require every exact approved declaration transition once",
  );
  for (const record of added) {
    assert.equal(occurrences(base, record), 0, "an added declaration must be new");
    assert.equal(occurrences(head, record), 1, "require every exact added declaration once");
  }
  const kept = head.filter((record) => !added.some((extra) => isDeepStrictEqual(record, extra)));
  assert.deepEqual(kept, expected, message);
}
