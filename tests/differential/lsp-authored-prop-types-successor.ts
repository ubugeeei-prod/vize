// Retain the original fix-history packets while admitting only the checked
// props display: a component's whole-props check prints the child's props and
// Vue's public attrs instead of generated aliases. Only message text changes.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { sha256 } from "./sha256.ts";

type Change = { at: Array<string | number>; before: string; after: string };
type Entry = { id: string; changes: Change[] };
const receiptPath = "tests/_fixtures/differential/lsp-history/authored-prop-types-successor.json";
const receiptSha256 = "1817eb13ebb9a30b97944efb1d62448fb50776982c5e3b26dad52add999f0390";

export function withAuthoredPropTypesSuccessor(
  root: string,
  id: string,
  previous: unknown,
): unknown {
  return withMessageSuccessor(
    root,
    id,
    previous,
    receiptPath,
    receiptSha256,
    "vize.lsp.authored-prop-types-successor.v1",
  );
}

/**
 * A component's instance and component value print under names taken from
 * its file instead of generated aliases and markers. Only message text changes.
 */
export function withComponentDisplayNamesSuccessor(
  root: string,
  id: string,
  previous: unknown,
): unknown {
  return withMessageSuccessor(
    root,
    id,
    previous,
    "tests/_fixtures/differential/lsp-history/component-display-names-successor.json",
    "ea5fe3714c30044f023ded0e868b27056271e98e99d8f5d16473a670cf9f3e5a",
    "vize.lsp.component-display-names-successor.v1",
  );
}

/**
 * A component's slots contract prints under the name the component exports
 * it as, `Slots`, instead of the generated `$Slots`. Only message text changes.
 */
export function withSlotsDisplayNameSuccessor(
  root: string,
  id: string,
  previous: unknown,
): unknown {
  return withMessageSuccessor(
    root,
    id,
    previous,
    "tests/_fixtures/differential/lsp-history/slots-display-name-successor.json",
    "502dd0a703f67471f353dd848eb021b8af36488b7d9e38230a7892ff40c8138e",
    "vize.lsp.slots-display-name-successor.v1",
  );
}

/**
 * `withDefaults` props omit their defaulted keys through Vue's `MappedOmit`
 * instead of the generated `$MappedOmit` copy. Only message text changes.
 */
export function withWithDefaultsDisplayNameSuccessor(
  root: string,
  id: string,
  previous: unknown,
): unknown {
  return withMessageSuccessor(
    root,
    id,
    previous,
    "tests/_fixtures/differential/lsp-history/with-defaults-display-name-successor.json",
    "2cdf39cb91c39bc850d7a2493e61b134d28c1ac7028785755cba9def653b75d4",
    "vize.lsp.with-defaults-display-name-successor.v1",
  );
}

function withMessageSuccessor(
  root: string,
  id: string,
  previous: unknown,
  receipt: string,
  digest: string,
  schema: string,
): unknown {
  const raw = fs.readFileSync(path.join(root, receipt));
  assert.equal(sha256(raw), digest);
  const record = JSON.parse(raw.toString("utf8"));
  assert.equal(record.schema, schema);
  assert.deepEqual(record.credit, { wholeProductNative: false, parity: false });
  const entry = (record.cases as Entry[]).find((row) => row.id === id);
  if (entry === undefined) return previous;
  assert(entry.changes.length > 0);
  const current = structuredClone(previous);
  for (const change of entry.changes) {
    const key = change.at.at(-1);
    assert.equal(key, "message", "only diagnostic message text may change");
    let parent: unknown = current;
    for (const step of change.at.slice(0, -1)) {
      assert(parent !== null && typeof parent === "object" && Object.hasOwn(parent, step));
      parent = (parent as Record<string | number, unknown>)[step];
    }
    assert(parent !== null && typeof parent === "object");
    const target = parent as Record<string, unknown>;
    assert.equal(target.message, change.before, `${id}: recorded message`);
    target.message = change.after;
  }
  return current;
}
