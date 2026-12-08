// Controlled frames for validator-law tests, never native execution evidence.
// Do not relabel retained real producer packets with synthetic build identity.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sha256 } from "../../../differential/sha256.ts";
import { frameMessage } from "../../../differential/lsp-wire.ts";
import { COMPLETION_RESOLVE_IDS } from "../../../differential/lsp-completion-native-witness.ts";
import { materializeWorkspace } from "../../../differential/lsp-manifest.ts";
import type { CompletionResolveContext } from "../../../differential/lsp-completion-resolve-successor.ts";
import type {
  JsonRpcMessage,
  LspFixture,
  NativeCompletionWitness,
} from "../../../differential/lsp-types.ts";

export function completionReferenceWitness(
  fixture: LspFixture,
  server: JsonRpcMessage[],
  workspaceUri: string,
  context: CompletionResolveContext,
): NativeCompletionWitness | undefined {
  if (!COMPLETION_RESOLVE_IDS.some((id) => id === fixture.id)) return undefined;
  const workspace = fileURLToPath(workspaceUri);
  const uri = pathToFileURL(path.join(workspace, fixture.entry)).href;
  const requestUri = pathToFileURL(path.join(workspace, "unit-native", `${fixture.entry}.ts`)).href;
  const nativeClient: JsonRpcMessage[] = [],
    nativeServer: JsonRpcMessage[] = [];
  for (const [index, request] of fixture.requests.entries()) {
    const id = index + 2;
    const response = server.find((message) => message.id === id && !message.method);
    assert(response);
    const previous = materializeWorkspace(request.result, workspaceUri);
    assert(Array.isArray(previous));
    // An explicit mock issuer supplies arbitrary opaque data. The returned
    // wrapper is constructed separately; the real oracle still reads its wire.
    const issued = previous.map((item: Record<string, unknown>) => ({
      ...item,
      data: { unitMockIssuer: item.label, opaque: [true, { retained: "unknown" }] },
    }));
    nativeClient.push({
      jsonrpc: "2.0",
      id,
      method: "textDocument/completion",
      params: { ...request.params, textDocument: { uri: requestUri } },
    });
    nativeServer.push({ jsonrpc: "2.0", id, result: issued });
    response.result = previous.map((item: Record<string, unknown>, index: number) => ({
      ...item,
      data: { vizeCompletion: { uri, revision: 1, requestUri, item: issued[index] } },
    }));
  }
  const client = Buffer.concat(nativeClient.map(frameMessage)),
    response = Buffer.concat(nativeServer.map(frameMessage));
  assert(context.build.binarySha256);
  return {
    sourceRevision: context.build.sourceRevision,
    binarySha256: context.build.binarySha256,
    sourceCliPid: 321,
    producer: context.producer,
    processes: [
      {
        launch: {
          parentPid: 321,
          parentExe: context.build.binaryPath ?? "unit-source-cli",
          parentSha256: context.build.binarySha256,
          pid: 654,
          real: context.producer.executable,
          args: ["--lsp", "--stdio"],
          sha256: context.producer.sha256,
        },
        clientWireBase64: client.toString("base64"),
        serverWireBase64: response.toString("base64"),
        clientWireSha256: sha256(client),
        serverWireSha256: sha256(response),
      },
    ],
  };
}
