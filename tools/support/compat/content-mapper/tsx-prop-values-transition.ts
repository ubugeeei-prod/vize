/** Only canonical helper definitions and their following generated addresses move. */
import assert from "node:assert/strict";
import { componentPropHelperEdits } from "./component-listener-keys-transition.ts";

export function applyTsxPropValues(previous: Buffer): Buffer {
  let current = previous.toString("utf8");
  assert.deepEqual(Buffer.from(current), previous, "lossless UTF-8 input");
  const edits = componentPropHelperEdits().map((edit) => {
    assert.equal(current.split(edit.before).length, 2, "one canonical helper predecessor");
    const start = Buffer.byteLength(current.slice(0, current.indexOf(edit.before)));
    return {
      ...edit,
      start,
      end: start + Buffer.byteLength(edit.before),
      delta: Buffer.byteLength(edit.after) - Buffer.byteLength(edit.before),
    };
  });
  for (const edit of edits) current = current.replace(edit.before, () => edit.after);
  const translate = (address: string): number => {
    const at = Number(address);
    assert.ok(
      edits.every((edit) => at <= edit.start || at >= edit.end),
      "authored mappings stay outside helper definitions",
    );
    const next =
      at + edits.filter((edit) => at >= edit.end).reduce((sum, edit) => sum + edit.delta, 0);
    assert.equal(
      String(next).length,
      address.length,
      "this successor retains mapping-address widths",
    );
    return next;
  };
  let mappings = 0;
  current = current.replace(
    /(\/\/ @vize-map: )(\d+):(\d+)( -> \d+:\d+)/gu,
    (_, prefix: string, start: string, end: string, source: string) => {
      mappings += 1;
      return `${prefix}${translate(start)}:${translate(end)}${source}`;
    },
  );
  assert.ok(mappings > 0, "router fixture retains its authored mapping");
  return Buffer.from(current);
}
