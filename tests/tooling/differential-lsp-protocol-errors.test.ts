import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { loadLspManifest } from "../differential/lsp-manifest.ts";
import { inspectLspObservation } from "../differential/lsp-report.ts";
import { referenceObservation, rewriteFrames } from "./support/lsp/differential-reference.ts";
import { root } from "./support/lsp/paths.ts";

test("reserved protocol fixtures require complete errors and retain the following shutdown", () => {
  const loaded = loadLspManifest(path.join(root, "tests/_fixtures/differential/lsp/manifest.json"));
  const fixture = loaded.cases.find(
    (current) => current.id === "lsp/regression/reserved-protocol-requests-20261205",
  );
  assert(fixture);
  assert.deepEqual(fixture.requests, [
    { params: {}, error: { code: -32601, message: "Method not found" } },
    {
      method: "$/cancelRequest",
      params: { id: 42 },
      error: { code: -32601, message: "Method not found" },
    },
  ]);
  const expected = [
    { requestId: 2, state: "equal" },
    { requestId: 3, state: "equal" },
  ];
  assert.deepEqual(inspectLspObservation(fixture, referenceObservation(fixture)), expected);

  for (const mutation of ["successful-null", "wrong-code", "wrong-message", "extra-result"]) {
    const observation = referenceObservation(fixture);
    rewriteFrames(observation, "server", (messages) => {
      const response = messages.find((message) => message.id === 2);
      assert(response);
      if (mutation === "successful-null") {
        delete response.error;
        response.result = null;
      } else if (mutation === "wrong-code") {
        response.error = { code: -32602, message: "Method not found" };
      } else if (mutation === "wrong-message") {
        response.error = { code: -32601, message: "Invalid request" };
      } else {
        response.result = null;
      }
    });
    assert.deepEqual(inspectLspObservation(fixture, observation), [
      { requestId: 2, state: "different" },
      { requestId: 3, state: "equal" },
    ]);
  }
});
