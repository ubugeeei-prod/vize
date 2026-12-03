import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ADMITTED_LINKED_REASON,
  readAdmittedLinkedSession,
  validateAdmittedLinkedSession,
} from "../differential/lsp-admitted-linked-editing.ts";
import { sourceSessionUnsupportedLegacy } from "../differential/lsp-source-sessions.ts";
import { root } from "./support/lsp/paths.ts";

test("linked edit histories pin both real source sessions without generic native credit", () => {
  const fixture = readAdmittedLinkedSession(root);
  assert.deepEqual(sourceSessionUnsupportedLegacy(fixture.data.sourceSession), {
    state: "unsupported",
    verdict: "unsupported-transition",
    comparator: "source-inspected-session",
    reason: ADMITTED_LINKED_REASON,
  });
  assert.deepEqual(fixture.initialize.nativeLinkedEditing, [false, true]);
  assert.equal(fixture.expected.length, 2);
});

test("linked source admission refuses shortened histories and a lost native refusal", () => {
  const fixture = readAdmittedLinkedSession(root);
  const files = new Map(fixture.files);
  files.set(
    "protocol/initialize.json",
    Buffer.from(JSON.stringify({ ...fixture.initialize, nativeLinkedEditing: [false] })),
  );
  assert.throws(() => validateAdmittedLinkedSession(fixture.data, files, fixture.expected));
  const expected = structuredClone(fixture.expected);
  expected[1]!.responses[1] = expected[0]!.responses[1]!;
  assert.throws(() => validateAdmittedLinkedSession(fixture.data, fixture.files, expected));
});
