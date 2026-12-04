import assert from "node:assert/strict";
import path from "node:path";
import { loadProductManifest, readPinnedArtifact, sha256 } from "./harness.mjs";
import type { FixtureData, PlannedLspFixture } from "./lsp-types.ts";

export const ADMITTED_LINKED_ID = "lsp/source-session/admitted-linked-editing-14357";
export const ADMITTED_LINKED_REASON =
  "The initial-document adapter cannot execute paired native opt-in/opt-out edit histories; the dedicated source executor checks complete public responses and retains the source-built raw sessions. Generic native parity is not checked.";
export const ADMITTED_LINKED_SESSION = {
  kind: "admitted-linked-editing-v1",
  state: "source-inspected",
  executor: "tests/tooling/lsp-admitted-linked-editing.test.ts",
  sessions: 2,
  plannedClientRpcCount: 10,
  genericNativeParityChecked: 0,
} as const;
export type AdmittedLinkedSession = typeof ADMITTED_LINKED_SESSION;
export const ADMITTED_LINKED_INITIALIZE = {
  initializationOptions: { editor: true, lint: false, typecheck: false, ecosystem: false },
  nativeLinkedEditing: [false, true],
  positions: [
    { line: 6, character: 6 },
    { line: 0, character: 11 },
    { line: 0, character: 12 },
  ],
} as const;

export function validateAdmittedLinkedSession(
  data: FixtureData,
  files: ReadonlyMap<string, Buffer>,
  expected: unknown,
): void {
  assert.equal(data.id, ADMITTED_LINKED_ID);
  assert.equal(data.entry, "App.vue");
  assert.equal(data.method, "source-session/admitted-linked-editing");
  assert.equal(data.openDocument, false);
  assert.deepEqual(data.initializationOptions, ADMITTED_LINKED_INITIALIZE.initializationOptions);
  assert.deepEqual(data.sourceSession, ADMITTED_LINKED_SESSION);
  assert.deepEqual(
    [...files.keys()],
    ["App.vue", "transition/malformed.vue", "transition/repaired.vue", "protocol/initialize.json"],
  );
  assert.equal(
    sha256(files.get("App.vue")!),
    "a6b9b98ede93ce6a05925dab002db48152949441499a8e362befe2078de3b135",
    "the historical #3471 input stays byte-exact",
  );
  assert.equal(
    files.get("transition/malformed.vue")!.toString("utf8"),
    "<template><p></p><div title='unterminated</template>",
  );
  assert.equal(
    files.get("transition/repaired.vue")!.toString("utf8"),
    "<template><span></span></template>",
  );
  assert.deepEqual(
    JSON.parse(files.get("protocol/initialize.json")!.toString("utf8")),
    ADMITTED_LINKED_INITIALIZE,
  );
  assert.deepEqual(expected, [
    {
      nativeLinkedEditing: false,
      responses: [
        { jsonrpc: "2.0", id: 2, result: { ranges: [range(6, 5, 8), range(6, 32, 35)] } },
        { jsonrpc: "2.0", id: 3, result: { ranges: [range(0, 11, 12), range(0, 15, 16)] } },
        { jsonrpc: "2.0", id: 4, result: { ranges: [range(0, 11, 15), range(0, 18, 22)] } },
      ],
    },
    {
      nativeLinkedEditing: true,
      responses: [
        { jsonrpc: "2.0", id: 2, result: { ranges: [range(6, 5, 8), range(6, 32, 35)] } },
        {
          jsonrpc: "2.0",
          id: 3,
          error: { code: -32012, message: "Native original template names refused" },
        },
        { jsonrpc: "2.0", id: 4, result: { ranges: [range(0, 11, 15), range(0, 18, 22)] } },
      ],
    },
  ]);
}

function range(line: number, start: number, end: number) {
  return { start: { line, character: start }, end: { line, character: end } };
}

type SessionExpected = {
  nativeLinkedEditing: boolean;
  responses: Array<{
    jsonrpc: "2.0";
    id: number;
    result?: unknown;
    error?: { code: number; message: string };
  }>;
};

export function assertCompleteAdmittedLinkedResponses(
  responses: readonly { id?: number }[],
  expected: readonly unknown[],
): void {
  assert.deepEqual(
    responses.map(({ id }) => id),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual(responses.slice(1, 4), expected);
  assert.deepEqual(responses[4], { jsonrpc: "2.0", id: 5, result: null });
}

export function readAdmittedLinkedSession(repository: string) {
  const packRoot = path.join(repository, "tests/_fixtures/differential/lsp");
  const manifest = loadProductManifest(path.join(packRoot, "manifest.json"), "lsp");
  const planned = (manifest.cases as PlannedLspFixture[]).find(
    (entry) => entry.id === ADMITTED_LINKED_ID,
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
  validateAdmittedLinkedSession(data, files, expected);
  return {
    data,
    files,
    expected: expected as SessionExpected[],
    caseSha256: sha256(rawCase),
    initialize: JSON.parse(
      files.get("protocol/initialize.json")!.toString("utf8"),
    ) as typeof ADMITTED_LINKED_INITIALIZE,
  };
}
