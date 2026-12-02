import { recoverRetainedSlotExtensions } from "./helpers/retained-slot-consumer-custody.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  baseCommit,
  recoverSlotProbeExtensions,
  slotProbeConsumerCases,
} from "./helpers/slot-probe-consumer-custody.ts";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));

for (const entry of slotProbeConsumerCases) {
  test(`${entry.source}: exact probe additions recover the frozen ${baseCommit} owner`, () => {
    const before = read(entry.before);
    assert.equal(createHash("sha256").update(before).digest("hex"), entry.digest);
    const current = recoverRetainedSlotExtensions(
      entry.source,
      read(entry.source).toString("utf8"),
    );
    assert.deepEqual(Buffer.from(recoverSlotProbeExtensions(entry.source, current)), before);
    assert.notDeepEqual(
      Buffer.from(recoverSlotProbeExtensions(entry.source, `${current}\n// unreviewed edit\n`)),
      before,
    );
    const first = entry.additions[0];
    assert.throws(() => recoverSlotProbeExtensions(entry.source, current.replace(first, "")));
    assert.throws(() => recoverSlotProbeExtensions(entry.source, current + first));
  });
}
