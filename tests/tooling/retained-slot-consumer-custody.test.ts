import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  baseCommit,
  recoverRetainedSlotExtensions,
  retainedSlotConsumerCases,
} from "./helpers/retained-slot-consumer-custody.ts";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root));

for (const entry of retainedSlotConsumerCases) {
  test(`${entry.source}: retained-slot additions recover exact ${baseCommit} owner`, () => {
    const before = read(entry.before);
    assert.equal(createHash("sha256").update(before).digest("hex"), entry.digest);
    const live = read(entry.source).toString("utf8");
    assert.deepEqual(Buffer.from(recoverRetainedSlotExtensions(entry.source, live)), before);
    assert.notDeepEqual(
      Buffer.from(recoverRetainedSlotExtensions(entry.source, `${live}\n// unreviewed edit\n`)),
      before,
    );
    assert.throws(() =>
      recoverRetainedSlotExtensions(entry.source, live.replace(entry.addition, "")),
    );
    assert.throws(() => recoverRetainedSlotExtensions(entry.source, live + entry.addition));
  });
}
