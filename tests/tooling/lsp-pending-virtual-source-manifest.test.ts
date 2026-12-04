import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertCompletePendingVirtualResponses,
  PENDING_VIRTUAL_REASON,
  readPendingVirtualSourceSession,
  validatePendingVirtualSourceSession,
} from "../differential/lsp-pending-virtual-source.ts";
import { sourceSessionUnsupportedLegacy } from "../differential/lsp-source-sessions.ts";
import { root } from "./support/lsp/paths.ts";

test("pending virtual source input pins the immediate edit session without generic native credit", () => {
  const fixture = readPendingVirtualSourceSession(root);
  assert.deepEqual(sourceSessionUnsupportedLegacy(fixture.data.sourceSession), {
    state: "unsupported",
    verdict: "unsupported-transition",
    comparator: "source-inspected-session",
    reason: PENDING_VIRTUAL_REASON,
  });
  assert.deepEqual(
    fixture.expected.map(({ result }) => result.length),
    [5, 5, 4, 4, 3, 5],
  );
});

test("pending virtual source comparison refuses stale, shortened, duplicate and reordered replies", () => {
  const fixture = readPendingVirtualSourceSession(root);
  const responses = [
    { jsonrpc: "2.0", id: 1, result: { capabilities: {} } },
    ...fixture.expected,
    { jsonrpc: "2.0", id: 8, result: null },
  ];
  assertCompletePendingVirtualResponses(responses, fixture.expected);
  for (const changed of [
    responses.slice(0, -1),
    [...responses, responses[1]!],
    [responses[0]!, responses[2]!, responses[1]!, ...responses.slice(3)],
    responses.map((response) =>
      response.id === 5 ? { ...response, result: fixture.expected[1]!.result } : response,
    ),
  ])
    assert.throws(() => assertCompletePendingVirtualResponses(changed, fixture.expected));
  const stale = structuredClone(fixture.expected);
  stale[3]!.result = stale[1]!.result;
  assert.throws(() => validatePendingVirtualSourceSession(fixture.data, fixture.files, stale));
  const files = new Map(fixture.files);
  files.set("transition/changed.art.vue", files.get("Warm.art.vue")!);
  assert.throws(() => validatePendingVirtualSourceSession(fixture.data, files, fixture.expected));
});
