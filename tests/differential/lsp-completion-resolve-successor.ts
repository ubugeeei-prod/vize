// Closed successor: preserve every original field, then construct only the
// added resolve data from an independently issued native request/response.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { sha256 } from "./sha256.ts";
import { decodeFrames } from "./lsp-wire.ts";
import type { CompletionNativeProducer } from "./lsp-completion-native-witness.ts";
import type { BuildIdentity, JsonRpcMessage, LspFixture, WireObservation } from "./lsp-types.ts";

const cases: Record<
  string,
  { caseSha256: string; expectedSha256: string; semanticSha256: string; count: number }
> = {
  "lsp/regression/component-member-completion-12581": {
    caseSha256: "99faca6673ea74992448655fc9be753530c08b58b36de8cc312cd01c4c247699",
    expectedSha256: "1bbd8af6d9cec91d1a6e2696eaa65674825edc0e1756738fec4f50f927110a93",
    semanticSha256: "d6417c8a9838ca0bb6ccfe9b3e9be96c34d0562e6c1eb485b90f04e3076f95fe",
    count: 30,
  },
  "lsp/regression/template-string-literal-completion": {
    caseSha256: "b5dbf4c331e452bc90d687f5271d51897e562ba04413110d9905cf1132adc904",
    expectedSha256: "07a4173f5155c3ccb1be0ba81dec97951d7c8aac4d555c342f5aa48826999a5e",
    semanticSha256: "102b304fdab4936a7d6d0a84e736c35d573a226b3a5a8ffd7002230fa6ee60fb",
    count: 2,
  },
};

export type CompletionResolveContext = { build: BuildIdentity; producer: CompletionNativeProducer };

function object(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function decode(base64: string, expectedHash: string): JsonRpcMessage[] {
  const bytes = Buffer.from(base64, "base64");
  assert.equal(sha256(bytes), expectedHash, "native issued wire changed");
  return decodeFrames(bytes).messages;
}

// `vize lsp` execs the `vize-lsp` server beside the binary under test, so the
// native producer's parent is either that binary or its companion server.
function sourceServerSha256s(build: BuildIdentity): string[] {
  assert(build.binarySha256);
  const hashes = [build.binarySha256];
  if (!build.binaryPath) return hashes;
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const server = path.join(
    path.dirname(path.resolve(root, build.binaryPath)),
    process.platform === "win32" ? "vize-lsp.exe" : "vize-lsp",
  );
  if (fs.existsSync(server)) hashes.push(sha256(fs.readFileSync(server)));
  return hashes;
}

export function withCompletionResolveDataSuccessor(
  fixture: LspFixture,
  expected: JsonRpcMessage,
  observation: WireObservation,
  context?: CompletionResolveContext,
): JsonRpcMessage {
  const closed = cases[fixture.id];
  if (!closed) return expected;
  assert(context, "independent source/native launch identity required");
  assert.equal(fixture.case.sha256, closed.caseSha256);
  assert.equal(fixture.data.expected.sha256, closed.expectedSha256);
  assert.equal(
    sha256(Buffer.from(JSON.stringify(expected.result))),
    closed.semanticSha256,
    "every original completion field and ordering is immutable",
  );
  assert(Array.isArray(expected.result));
  assert.equal(expected.result.length, closed.count);
  const witness = observation.nativeCompletionWitness;
  assert(witness, "same-session native issued-value witness required");
  assert.equal(witness.sourceRevision, context.build.sourceRevision);
  assert.equal(witness.binarySha256, context.build.binarySha256);
  assert.deepEqual(witness.producer, context.producer);
  assert.equal(context.producer.version, "Version 7.0.2");
  assert(Number.isSafeInteger(witness.sourceCliPid) && witness.sourceCliPid > 0);
  assert(observation.workspaceUri);
  const uri = pathToFileURL(path.join(fileURLToPath(observation.workspaceUri), fixture.entry)).href;
  const clients = decodeFrames(Buffer.from(observation.clientWireBase64, "base64")).messages;
  const opens = clients.filter((message) => message.method === "textDocument/didOpen");
  assert.equal(opens.length, 1);
  assert.equal(clients.filter((message) => message.method === "textDocument/didChange").length, 0);
  const document = object(opens[0].params?.textDocument);
  assert.equal(document.uri, uri);
  assert.equal(document.version, fixture.data.documentVersion);
  assert.equal(document.version, 1);
  const issued: { uri: string; item: Record<string, unknown> }[] = [];
  let requests = 0;
  const parentSha256s = sourceServerSha256s(context.build);
  for (const process of witness.processes) {
    // Unix `vize lsp` execs `vize-lsp` in place; Windows starts it as a child.
    const sourcePid: number =
      process.launch.parentSha256 === context.build.binarySha256
        ? process.launch.parentPid
        : (process.launch.launcherPid ?? process.launch.parentPid);
    assert.equal(sourcePid, witness.sourceCliPid);
    assert(
      parentSha256s.includes(process.launch.parentSha256),
      "native producer must be launched by the source-built language server",
    );
    assert.equal(process.launch.sha256, context.producer.sha256);
    assert.equal(process.launch.real, context.producer.executable);
    if (!process.launch.args.includes("--lsp")) continue;
    assert.deepEqual(process.launch.args, ["--lsp", "--stdio"]);
    const nativeClients = decode(process.clientWireBase64, process.clientWireSha256);
    const nativeServer = decode(process.serverWireBase64, process.serverWireSha256);
    for (const request of nativeClients.filter(
      (message) => message.method === "textDocument/completion",
    )) {
      requests++;
      const replies = nativeServer.filter(
        (message) => message.id === request.id && !message.method,
      );
      assert.equal(replies.length, 1);
      assert(!replies[0].error);
      const raw = replies[0].result;
      if (!Array.isArray(raw))
        assert(!object(raw).itemDefaults, "unobserved native defaults require review");
      const items = Array.isArray(raw) ? raw : object(raw).items;
      assert(Array.isArray(items));
      const requestUri = object(request.params?.textDocument).uri;
      assert.equal(typeof requestUri, "string");
      for (const item of items) issued.push({ uri: requestUri as string, item: object(item) });
    }
  }
  const frontendRequests = clients.filter(
    (message) => message.method === "textDocument/completion",
  );
  assert.equal(requests, frontendRequests.length, "one native completion per frontend request");
  for (const request of frontendRequests) {
    assert.equal(object(request.params?.textDocument).uri, uri);
    assert.deepEqual(request.params?.position, fixture.requests[0].params.position);
  }
  return {
    ...expected,
    result: expected.result.map((previous: unknown) => {
      const item = object(previous);
      assert(!Object.hasOwn(item, "data"));
      const matches: typeof issued = [];
      for (const candidate of issued.filter((candidate) => candidate.item.label === item.label))
        if (!matches.some((previous) => isDeepStrictEqual(previous, candidate)))
          matches.push(candidate);
      assert.equal(
        matches.length,
        1,
        `one independently issued native item for ${String(item.label)}`,
      );
      // The full native item is the oracle, including fields the mapper does not
      // know. Nothing is inferred from the returned server data or normalized.
      return {
        ...item,
        data: {
          vizeCompletion: { uri, revision: 1, requestUri: matches[0].uri, item: matches[0].item },
        },
      };
    }),
  };
}
