import assert from "node:assert/strict";
import path from "node:path";
import { loadProductManifest, readPinnedArtifact, sha256 } from "./harness.mjs";
import type { FixtureData, PlannedLspFixture } from "./lsp-types.ts";

export const PENDING_VIRTUAL_ID = "lsp/source-session/pending-virtual-source-14369";
export const PENDING_VIRTUAL_REASON =
  "The initial-document adapter cannot execute a warm projection followed by an unsaved change and immediate references; the dedicated source executor retains complete public responses and raw source sessions. Generic native parity is not checked.";
export const PENDING_VIRTUAL_SESSION = {
  kind: "pending-virtual-source-v1",
  state: "source-inspected",
  executor: "tests/tooling/lsp-pending-virtual-source.test.ts",
  sessions: 1,
  plannedClientRpcCount: 8,
  genericNativeParityChecked: 0,
} as const;
export type PendingVirtualSourceSession = typeof PENDING_VIRTUAL_SESSION;
export const PENDING_VIRTUAL_INITIALIZE = { editor: true, lint: false, typecheck: true };

const range = (line: number, character: number) => ({
  start: { line, character },
  end: { line, character: character + 6 },
});
// Independently authored physical UTF-16 ranges, including the astral character.
const original = [range(1, 6), range(2, 14), range(7, 8), range(10, 14), range(12, 33)];
const changed = [range(1, 6), range(2, 14), range(8, 8), range(11, 14)];
export const PENDING_VIRTUAL_REQUESTS = [
  { file: "Foreign.art.vue", includeDeclaration: true, ranges: original },
  { file: "Warm.art.vue", includeDeclaration: true, ranges: original },
  { file: "Warm.art.vue", includeDeclaration: false, ranges: original.slice(1) },
  { file: "Warm.art.vue", includeDeclaration: true, ranges: changed },
  { file: "Warm.art.vue", includeDeclaration: false, ranges: changed.slice(1) },
  { file: "Foreign.art.vue", includeDeclaration: true, ranges: original },
] as const;
const responses = PENDING_VIRTUAL_REQUESTS.map(({ file, ranges }, index) => ({
  jsonrpc: "2.0",
  id: index + 2,
  result: ranges.map((value) => ({ uri: "${workspace}/" + file, range: value })),
}));

export function validatePendingVirtualSourceSession(
  data: FixtureData,
  files: ReadonlyMap<string, Buffer>,
  expected: unknown,
): void {
  assert.equal(data.id, PENDING_VIRTUAL_ID);
  assert.equal(data.provenance.fixCommit, "ba3a360c1a17c0775154e76e24afe6afe3252abc");
  assert.equal(data.entry, "Warm.art.vue");
  assert.equal(data.method, "source-session/pending-virtual-source");
  assert.equal(data.openDocument, false);
  assert.deepEqual(data.initializationOptions, PENDING_VIRTUAL_INITIALIZE);
  assert.deepEqual(data.sourceSession, PENDING_VIRTUAL_SESSION);
  assert.deepEqual(
    [...files.keys()],
    ["Warm.art.vue", "transition/changed.art.vue", "Child.vue", "tsconfig.json"],
  );
  assert.equal(
    sha256(files.get("Warm.art.vue")!),
    "9ba194ddf4d076b3f9a0acc9474e8b067e7f15a0eda610d61bbac7e3634daf74",
    "the original art, shadowed bindings and astral characters stay byte-exact",
  );
  assert.equal(
    files.get("transition/changed.art.vue")!.toString("utf8"),
    files
      .get("Warm.art.vue")!
      .toString("utf8")
      .replace("<art title=", "<!-- edited Ω🧭 -->\n<art title=")
      .replace("<footer>{{ shared }}</footer>", "<footer>removed</footer>"),
  );
  assert.deepEqual(expected, responses);
}

export function assertCompletePendingVirtualResponses(
  actual: readonly { id?: number }[],
  expected: readonly unknown[],
): void {
  assert.deepEqual(
    actual.map(({ id }) => id),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.deepEqual(actual.slice(1, 7), expected);
  assert.deepEqual(actual[7], { jsonrpc: "2.0", id: 8, result: null });
}

export function readPendingVirtualSourceSession(repository: string) {
  const packRoot = path.join(repository, "tests/_fixtures/differential/lsp");
  const manifest = loadProductManifest(path.join(packRoot, "manifest.json"), "lsp");
  const planned = (manifest.cases as PlannedLspFixture[]).find(
    ({ id }) => id === PENDING_VIRTUAL_ID,
  );
  assert(planned);
  const rawCase = readPinnedArtifact(packRoot, planned.case);
  const data = JSON.parse(rawCase.toString("utf8")) as FixtureData;
  assert(data.files);
  assert.equal(planned.requestCount, 0);
  assert.deepEqual(planned.initializationOptions, data.initializationOptions);
  assert.deepEqual(
    planned.inputs.files,
    data.files.map(({ source: file, sha256: hash }) => ({ path: file, sha256: hash })),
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
  validatePendingVirtualSourceSession(data, files, expected);
  return { data, files, expected: expected as typeof responses, caseSha256: sha256(rawCase) };
}
