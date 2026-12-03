import assert from "node:assert/strict";
import path from "node:path";
import { loadProductManifest, readPinnedArtifact, sha256 } from "./harness.mjs";
import type { FixtureData, PlannedLspFixture } from "./lsp-types.ts";

export const FIRST_FILE_WORKSPACE_ID = "lsp/source-session/first-file-workspace-14345";
export const FIRST_FILE_WORKSPACE_REASON =
  "The initial-document adapter always sends a file root URI and cannot execute mixed virtual/file initialization; the dedicated source executor retains its full public responses and wire. Generic native parity is not checked.";
export const FIRST_FILE_WORKSPACE_SESSION = {
  kind: "first-file-workspace-v1",
  state: "source-inspected",
  executor: "tests/tooling/lsp-virtual-workspace-folders.test.ts",
  sessions: 4,
  plannedClientRpcCount: 16,
  genericNativeParityChecked: 0,
} as const;
export type FirstFileWorkspaceSession = typeof FIRST_FILE_WORKSPACE_SESSION;
export const FIRST_FILE_WORKSPACE_INITIALIZE = {
  initializationOptions: { lint: false, typecheck: false, ecosystem: false },
  virtualUri: "memfs:///virtual",
  scenarios: [
    { name: "file-only", rootUri: null, folderOrder: ["file"] },
    { name: "virtual-first", rootUri: null, folderOrder: ["virtual", "file"] },
    { name: "file-first", rootUri: null, folderOrder: ["file", "virtual"] },
    { name: "virtual-root-and-first-folder", rootUri: "virtual", folderOrder: ["virtual", "file"] },
  ],
} as const;
export const FIRST_FILE_WORKSPACE_EXPECTED = {
  hoverProvider: "absent",
  documentFormattingProvider: true,
  hover: null,
  formatting: [
    {
      range: { start: { line: 0, character: 0 }, end: { line: 1, character: 0 } },
      newText: "<template>\n    <section>\n        <p>hello</p>\n    </section>\n</template>\n",
    },
  ],
} as const;

export function validateFirstFileWorkspaceSession(
  data: FixtureData,
  files: ReadonlyMap<string, Buffer>,
  expected: unknown,
): void {
  assert.equal(data.id, FIRST_FILE_WORKSPACE_ID);
  assert.equal(data.entry, "App.vue");
  assert.equal(data.method, "source-session/first-file-workspace");
  assert.equal(data.openDocument, false);
  assert.deepEqual(
    data.initializationOptions,
    FIRST_FILE_WORKSPACE_INITIALIZE.initializationOptions,
  );
  assert.deepEqual(data.sourceSession, FIRST_FILE_WORKSPACE_SESSION);
  assert.deepEqual([...files.keys()], ["App.vue", "vite.config.mjs", "protocol/initialize.json"]);
  const initialize = files.get("protocol/initialize.json");
  assert(initialize);
  assert.deepEqual(
    JSON.parse(initialize.toString("utf8")) as unknown,
    FIRST_FILE_WORKSPACE_INITIALIZE,
  );
  assert.deepEqual(expected, FIRST_FILE_WORKSPACE_EXPECTED);
}

export function readFirstFileWorkspaceSession(repository: string) {
  const packRoot = path.join(repository, "tests/_fixtures/differential/lsp");
  const manifest = loadProductManifest(path.join(packRoot, "manifest.json"), "lsp");
  const planned = (manifest.cases as PlannedLspFixture[]).find(
    (entry) => entry.id === FIRST_FILE_WORKSPACE_ID,
  );
  assert(planned);
  const rawCase = readPinnedArtifact(packRoot, planned.case);
  const data = JSON.parse(rawCase.toString("utf8")) as FixtureData;
  assert(data.files);
  assert.equal(planned.requestCount, 0);
  assert.deepEqual(planned.initializationOptions, data.initializationOptions);
  assert.deepEqual(
    planned.inputs.files,
    data.files.map((file) => ({ path: file.source, sha256: file.sha256 })),
  );
  const directory = path.join(packRoot, planned.inputs.root);
  const files = new Map(
    data.files.map((file) => [
      file.runtimePath,
      readPinnedArtifact(directory, { path: file.source, sha256: file.sha256 }),
    ]),
  );
  const expected: unknown = JSON.parse(
    readPinnedArtifact(directory, {
      path: data.expected.source,
      sha256: data.expected.sha256,
    }).toString("utf8"),
  );
  validateFirstFileWorkspaceSession(data, files, expected);
  return {
    data,
    files,
    caseSha256: sha256(rawCase),
    initialize: JSON.parse(
      files.get("protocol/initialize.json")!.toString("utf8"),
    ) as typeof FIRST_FILE_WORKSPACE_INITIALIZE,
    expected: expected as typeof FIRST_FILE_WORKSPACE_EXPECTED,
  };
}
