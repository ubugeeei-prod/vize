import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ADMITTED_LINKED_REASON,
  assertCompleteAdmittedLinkedResponses,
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

test("complete linked history validation refuses duplicate, extra and reordered responses", () => {
  const expected = readAdmittedLinkedSession(root).expected[1]!.responses;
  const responses = [
    { jsonrpc: "2.0", id: 1, result: { capabilities: {} } },
    ...expected,
    { jsonrpc: "2.0", id: 5, result: null },
  ];
  assertCompleteAdmittedLinkedResponses(responses, expected);
  for (const changed of [
    [...responses, expected[0]!],
    [...responses, { jsonrpc: "2.0", id: 99, result: null }],
    [responses[0]!, responses[2]!, responses[1]!, responses[3]!, responses[4]!],
    responses.map((response) => (response.id === 3 ? { ...response, result: null } : response)),
  ]) {
    assert.throws(() => assertCompleteAdmittedLinkedResponses(changed, expected));
  }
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
