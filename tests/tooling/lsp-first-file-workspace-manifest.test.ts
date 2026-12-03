import assert from "node:assert/strict";
import { test } from "node:test";
import {
  FIRST_FILE_WORKSPACE_REASON,
  readFirstFileWorkspaceSession,
  validateFirstFileWorkspaceSession,
} from "../differential/lsp-first-file-workspace.ts";
import { sourceSessionUnsupportedLegacy } from "../differential/lsp-source-sessions.ts";
import { root } from "./support/lsp/paths.ts";

test("first file workspace fixture pins the real mixed-URI session and refuses generic parity credit", () => {
  const fixture = readFirstFileWorkspaceSession(root);
  assert.deepEqual(sourceSessionUnsupportedLegacy(fixture.data.sourceSession), {
    state: "unsupported",
    verdict: "unsupported-transition",
    comparator: "source-inspected-session",
    reason: FIRST_FILE_WORKSPACE_REASON,
  });
  assert.equal(fixture.initialize.scenarios.length, 4);
});

test("first file workspace contract refuses changed initialization order and response expectations", () => {
  const fixture = readFirstFileWorkspaceSession(root);
  const files = new Map(fixture.files);
  files.set(
    "protocol/initialize.json",
    Buffer.from(
      JSON.stringify({
        ...fixture.initialize,
        scenarios: fixture.initialize.scenarios.slice(1),
      }),
    ),
  );
  assert.throws(() => validateFirstFileWorkspaceSession(fixture.data, files, fixture.expected));
  assert.throws(() =>
    validateFirstFileWorkspaceSession(fixture.data, fixture.files, {
      ...fixture.expected,
      hover: { contents: "unexpected hover" },
    }),
  );
});
