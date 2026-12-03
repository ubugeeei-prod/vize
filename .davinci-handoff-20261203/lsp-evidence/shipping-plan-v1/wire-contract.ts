/** Raw replay only. Callers must retain actual FDs/status before supplying these bytes. */
import assert from "node:assert/strict";
import type { Project } from "./schedule.ts";

type ObjectValue = Record<string, unknown>;
export interface Frame {
  message: ObjectValue;
  start: number;
  end: number;
}
export interface Chunk {
  start: number;
  end: number;
  ns: string;
}
export interface TimedFrame extends Frame {
  ns: bigint;
}
const object = (value: unknown): ObjectValue => {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as ObjectValue;
};
const utf8 = (value: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(value);
const same = (actual: unknown, expected: unknown, message?: string): void =>
  assert.deepEqual(actual, expected, message);
export function decodeFrames(bytes: Buffer): Frame[] {
  assert(
    bytes.length <= 128 * 1024 * 1024,
    "decoding bound; rawFD files must remain intact on refusal",
  );
  const result: Frame[] = [];
  let start = 0;
  while (start < bytes.length) {
    const separator = bytes.indexOf("\r\n\r\n", start);
    assert(separator >= start, "complete framing header required");
    const header = bytes.subarray(start, separator);
    assert([...header].every((value) => value < 128));
    const lengths = [...header.toString("ascii").matchAll(/^Content-Length: ([0-9]+)$/gim)];
    assert.equal(lengths.length, 1);
    const length = Number(lengths[0]?.[1]);
    assert(Number.isSafeInteger(length) && length >= 0);
    const end = separator + 4 + length;
    assert(end <= bytes.length, "complete body required");
    result.push({
      message: object(JSON.parse(utf8(bytes.subarray(separator + 4, end)))),
      start,
      end,
    });
    start = end;
  }
  return result;
}
export function timedFrames(bytes: Buffer, chunks: readonly Chunk[]): TimedFrame[] {
  let offset = 0,
    previousNs = -1n;
  for (const chunk of chunks) {
    assert.equal(chunk.start, offset);
    assert(Number.isSafeInteger(chunk.end) && chunk.end > offset && chunk.end <= bytes.length);
    assert.match(chunk.ns, /^[0-9]+$/u);
    assert(BigInt(chunk.ns) >= previousNs);
    previousNs = BigInt(chunk.ns);
    offset = chunk.end;
  }
  assert.equal(offset, bytes.length, "all original bytes require clock coverage");
  return decodeFrames(bytes).map((frame) => {
    const completion = chunks.find((chunk) => chunk.start < frame.end && chunk.end >= frame.end);
    assert(completion);
    return { ...frame, ns: BigInt(completion.ns) };
  });
}

export const NO_POLL_REQUEST_ORDER = [
  "initialize",
  "textDocument/hover",
  "textDocument/definition",
  "textDocument/references",
  "textDocument/prepareRename",
  "textDocument/rename",
  "textDocument/definition",
  "textDocument/completion",
  "textDocument/completion",
  "textDocument/definition",
  "textDocument/completion",
  "textDocument/definition",
  "textDocument/completion",
  "textDocument/completion",
  "workspace/symbol",
  "textDocument/definition",
  "workspace/willRenameFiles",
  "textDocument/definition",
  "workspace/symbol",
  "textDocument/documentSymbol",
  "textDocument/definition",
  "workspace/symbol",
  "textDocument/documentSymbol",
  "textDocument/definition",
  "shutdown",
] as const;
export function assertCompleteClientGraph(frames: readonly Frame[]): {
  requests: number;
  notifications: 27;
  pollExtraRequests: number;
} {
  const requests = frames.filter((frame) => Object.hasOwn(frame.message, "id"));
  assert(requests.length >= 25);
  assert.equal(frames.length, requests.length + 27);
  assert.deepEqual(
    requests.slice(0, 19).map((frame) => frame.message.method),
    NO_POLL_REQUEST_ORDER.slice(0, 19),
  );
  let cursor = 19;
  // These are the original expectNullResponse do/while blocks, not retries introduced by this reader.
  for (const method of [
    "textDocument/documentSymbol",
    "textDocument/definition",
    "workspace/symbol",
    "textDocument/documentSymbol",
  ]) {
    const first = cursor;
    while (requests[cursor]?.message.method === method) {
      assert.deepEqual(
        requests[cursor]!.message.params,
        requests[first]!.message.params,
        "one original poll block repeats exact params only",
      );
      cursor += 1;
    }
    assert(cursor > first, "every original null-oracle block must run");
  }
  assert.deepEqual(
    requests.slice(cursor).map((frame) => frame.message.method),
    ["textDocument/definition", "shutdown"],
  );
  assert.deepEqual(
    requests.map((frame) => frame.message.id),
    Array.from({ length: requests.length }, (_, index) => index + 1),
  );
  const expected = new Map<string, number>([
    ["initialized", 1],
    ["textDocument/didOpen", 4],
    ["textDocument/didChange", 12],
    ["workspace/didCreateFiles", 2],
    ["workspace/didDeleteFiles", 2],
    ["workspace/didRenameFiles", 1],
    ["textDocument/didClose", 4],
    ["exit", 1],
  ]);
  const actual = new Map<string, number>();
  for (const frame of frames.filter((frame) => !Object.hasOwn(frame.message, "id"))) {
    assert(typeof frame.message.method === "string");
    actual.set(frame.message.method, (actual.get(frame.message.method) ?? 0) + 1);
  }
  assert.deepEqual([...actual].sort(), [...expected].sort());
  return { requests: requests.length, notifications: 27, pollExtraRequests: requests.length - 25 };
}

export interface ProjectContract {
  project: Project;
  workspaceUri: string;
  importerSuffix: string;
  dependencySuffix: string;
  copiedSuffix: string;
  renamedSuffix: string;
  copiedImportSpecifier: string;
  originalImportSpecifier: string;
  renamedImportSpecifier: string;
  dependencyEditAnchor: string;
  dependencyEditReplacement: string;
  marker: string;
  tagAnchor: string;
}
function position(source: string, anchor: string, end: boolean): ObjectValue {
  const index = source.indexOf(anchor);
  assert(index >= 0 && source.lastIndexOf(anchor) === index);
  const offset = index + (end ? anchor.length : anchor.lastIndexOf("<") + 1);
  const prefix = source.slice(0, offset),
    last = prefix.lastIndexOf("\n");
  return { line: prefix.split("\n").length - 1, character: offset - last - 1 };
}
function replaceUnique(source: string, anchor: string, replacement: string): string {
  const index = source.indexOf(anchor);
  assert(index >= 0 && source.lastIndexOf(anchor) === index);
  return source.slice(0, index) + replacement + source.slice(index + anchor.length);
}
/** Select by original state, complete params and revision, with numeric IDs only as sanity checks. */
export function selectEndpoints(
  frames: readonly Frame[],
  contract: ProjectContract,
): { critical: Frame; created: Frame | null } {
  const versions = new Map<string, number>(),
    original = new Map<string, string>();
  let importer = "",
    dependency = "",
    copied = "",
    creates = 0,
    deletes = 0,
    markerQueried = false;
  let critical: Frame | null = null,
    created: Frame | null = null;
  const uri = (suffix: string): string => {
    assert(!suffix.startsWith("/") && !suffix.split("/").includes(".."));
    assert.equal(new URL(contract.workspaceUri).protocol, "file:");
    return new URL(
      suffix,
      contract.workspaceUri.endsWith("/") ? contract.workspaceUri : `${contract.workspaceUri}/`,
    ).href;
  };
  const expectedImporter = uri(contract.importerSuffix),
    expectedDependency = uri(contract.dependencySuffix),
    expectedCopied = uri(contract.copiedSuffix),
    expectedRenamed = uri(contract.renamedSuffix);
  for (const frame of frames) {
    const message = frame.message,
      method = message.method;
    if (typeof method !== "string") continue;
    const params = object(message.params ?? {});
    if (method === "initialize") assert.equal(params.rootUri, contract.workspaceUri);
    if (method === "textDocument/didOpen") {
      const document = object(params.textDocument);
      assert(
        typeof document.uri === "string" &&
          typeof document.text === "string" &&
          typeof document.version === "number",
      );
      original.set(document.uri, document.text);
      versions.set(document.uri, document.version);
      if (document.uri === expectedImporter) importer = document.uri;
      if (document.uri === expectedDependency) dependency = document.uri;
    }
    if (method === "textDocument/didChange") {
      const document = object(params.textDocument);
      assert(typeof document.uri === "string" && typeof document.version === "number");
      versions.set(document.uri, document.version);
      assert(Array.isArray(params.contentChanges) && params.contentChanges.length === 1);
      const edit = object(params.contentChanges[0]);
      assert(typeof edit.text === "string");
      same(
        params,
        {
          contentChanges: [{ text: edit.text }],
          textDocument: { uri: document.uri, version: document.version },
        },
        "original full-replacement notification, without incremental ranges or extra params",
      );
      if (document.uri === importer) {
        const before = original.get(importer);
        assert(before);
        const expected = [3, 6].includes(document.version)
          ? replaceUnique(before, contract.originalImportSpecifier, contract.copiedImportSpecifier)
          : document.version === 7
            ? replaceUnique(
                before,
                contract.originalImportSpecifier,
                contract.renamedImportSpecifier,
              )
            : before;
        assert.equal(
          edit.text,
          expected,
          "exact original importer overlay and repair bytes required",
        );
      }
      if (document.uri === dependency) {
        const before = original.get(dependency);
        assert(before);
        const expected =
          document.version === 3
            ? replaceUnique(
                before,
                contract.dependencyEditAnchor,
                contract.dependencyEditReplacement,
              )
            : before;
        assert.equal(
          edit.text,
          expected,
          "exact original dirty dependency and repair bytes required",
        );
      }
    }
    if (method === "workspace/didCreateFiles" || method === "workspace/didDeleteFiles") {
      assert(Array.isArray(params.files) && params.files.length === 1);
      const file = object(params.files[0]);
      assert(typeof file.uri === "string");
      same(params, { files: [{ uri: file.uri }] });
      if (method === "workspace/didCreateFiles") {
        assert.equal(file.uri, expectedCopied);
        assert(creates < 2);
        creates += 1;
        copied = file.uri;
      } else {
        assert.equal(file.uri, deletes === 0 ? expectedCopied : expectedRenamed);
        assert(deletes < 2);
        deletes += 1;
      }
    }
    if (method === "workspace/symbol" && params.query === contract.marker && creates === 2)
      markerQueried = true;
    if (
      !Object.hasOwn(message, "id") ||
      !["textDocument/definition", "textDocument/completion"].includes(method)
    )
      continue;
    const document = object(params.textDocument);
    if (document.uri !== importer) continue;
    const source = original.get(importer);
    assert(source && importer && dependency);
    const definitionPosition = position(source, contract.tagAnchor, false),
      completionPosition = position(source, contract.tagAnchor, true);
    if (
      contract.project === "hoppscotch" &&
      method === "textDocument/definition" &&
      creates === 1 &&
      deletes === 0 &&
      versions.get(importer) === 3 &&
      versions.get(dependency) === 3
    ) {
      assert.equal(critical, null);
      assert.equal(copied, expectedCopied);
      same(params, { textDocument: { uri: importer }, position: definitionPosition });
      assert.equal(message.id, 10);
      critical = frame;
    }
    if (
      contract.project === "primevue-showcase" &&
      method === "textDocument/completion" &&
      creates === 1 &&
      deletes === 1 &&
      versions.get(importer) === 4 &&
      versions.get(dependency) === 4
    ) {
      assert.equal(critical, null);
      same(params, { textDocument: { uri: importer }, position: completionPosition });
      assert.equal(message.id, 14);
      critical = frame;
    }
    if (
      method === "textDocument/definition" &&
      creates === 2 &&
      deletes === 1 &&
      versions.get(importer) === 6 &&
      versions.get(dependency) === 4 &&
      markerQueried
    ) {
      assert.equal(created, null);
      same(params, { textDocument: { uri: importer }, position: definitionPosition });
      assert.equal(message.id, 16);
      created = frame;
    }
  }
  assert(critical, "the precise original historical failure phase must occur exactly once");
  return { critical, created };
}
export function successfulResponse(request: Frame, server: readonly Frame[]): Frame {
  const matches = server.filter(
    (frame) => frame.message.id === request.message.id && !Object.hasOwn(frame.message, "method"),
  );
  assert.equal(matches.length, 1);
  const response = matches[0];
  assert(response);
  assert(!Object.hasOwn(response.message, "error"), "an actual error cannot become a fast sample");
  assert(Object.hasOwn(response.message, "result"));
  return response;
}
export function selectSuccessfulEndpoints(
  client: readonly Frame[],
  server: readonly Frame[],
  contract: ProjectContract,
): { critical: Frame; created: Frame } {
  assertCompleteClientGraph(client);
  const selected = selectEndpoints(client, contract);
  assert(selected.created, "the later marked-copy file lifecycle cannot be skipped");
  // Only these two measured RPCs must be transport successes here. Full original-oracle/ledger
  // reconciliation is a separate mandatory admission gate: original null-oracle polling can
  // legitimately contain its own transient failures or late responses, all retained unmodified.
  successfulResponse(selected.critical, server);
  successfulResponse(selected.created, server);
  return { critical: selected.critical, created: selected.created };
}
export function rpcNanoseconds(request: TimedFrame, server: readonly TimedFrame[]): bigint {
  const response = successfulResponse(request, server) as TimedFrame;
  assert(response.ns > request.ns);
  return response.ns - request.ns;
}
