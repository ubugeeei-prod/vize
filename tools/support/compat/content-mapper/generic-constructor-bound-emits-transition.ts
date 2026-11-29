/** Invert instantiated bound-constructor emits before older emitter custody. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeBoundConstructorContext } from "./bound-constructor-context-transition.ts";

export const genericConstructorBoundEmitsRecord =
  "tests/_fixtures/tooling/generic-constructor-bound-emits.json";
const recordSha256 = "40ab881132f2b8a0b6f897c212a41853d6b6dbff9fab776fc2c9913388223d1b";

type Identity = { bytes: number; sha256: string };
interface Transition {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  files: Array<{
    path: string;
    before: Identity;
    after: Identity;
    hunks: Array<{ before: string; after: string }>;
  }>;
}

const identity = (text: string): Identity => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});

let record: Transition | undefined;
function load(): Transition {
  if (record) return record;
  const raw = readFileSync(
    new URL(`../../../../${genericConstructorBoundEmitsRecord}`, import.meta.url),
    "utf8",
  );
  assert.equal(
    identity(raw).sha256,
    recordSha256,
    "immutable generic constructor bound emits transition",
  );
  const parsed = JSON.parse(raw) as Transition;
  assert.equal(parsed.schema, "vize.genericConstructorBoundEmitsSource.v1");
  assert.deepEqual(parsed.credit, { compiled: false, native: false, performance: false });
  record = parsed;
  return parsed;
}

/** The exact pre-bound-instance bytes of a recorded producer's current image; older images pass through. */
export function beforeGenericConstructorBoundEmits(path: string, current: string): string {
  current = beforeBoundConstructorContext(path, current);
  const file = load().files.find((entry) => entry.path === path);
  if (!file || identity(current).sha256 !== file.after.sha256) return current;
  assert.equal(
    Buffer.byteLength(current),
    file.after.bytes,
    `generic constructor bound emits producer: ${path}`,
  );
  for (const hunk of file.hunks) {
    assert.equal(
      current.split(hunk.after).length,
      2,
      `generic constructor bound emits hunk: ${path}`,
    );
    current = current.replace(hunk.after, () => hunk.before);
  }
  assert.deepEqual(
    identity(current),
    file.before,
    `generic constructor bound emits predecessor: ${path}`,
  );
  return current;
}
