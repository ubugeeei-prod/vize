import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { frameMessage } from "../../../../tests/differential/lsp-wire.ts";
import { expected, inputs, plans, SAMPLES, WARMUP, verifyWire } from "./contract.ts";

test("warm observer keeps all complete envelopes and refuses unplanned or stale wire", () => {
  const root = fileURLToPath(new URL("../../../../", import.meta.url));
  for (const input of inputs(root)) {
    const uri = "file:///independent-warm-input";
    const schedule = plans(input);
    const references = Array.from({ length: WARMUP + SAMPLES }, (_, index) => {
      const plan = schedule[index % schedule.length]!;
      return {
        jsonrpc: "2.0",
        id: index + 2,
        method: "textDocument/references",
        params: {
          textDocument: { uri: `${uri}/${plan.owner}.${input.extension}` },
          position: plan.position,
          context: { includeDeclaration: plan.includeDeclaration },
        },
      };
    });
    const requests = [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          rootUri: uri,
          capabilities: {},
          initializationOptions: { editor: true, lint: false, typecheck: true },
        },
      },
      { jsonrpc: "2.0", method: "initialized", params: {} },
      ...["Foreign", "Warm"].map((owner) => ({
        jsonrpc: "2.0",
        method: "textDocument/didOpen",
        params: {
          textDocument: {
            uri: `${uri}/${owner}.${input.extension}`,
            languageId: input.languageId,
            version: 1,
            text: input.source.toString("utf8"),
          },
        },
      })),
      ...references,
      { jsonrpc: "2.0", id: WARMUP + SAMPLES + 2, method: "shutdown" },
      { jsonrpc: "2.0", method: "exit" },
    ];
    const replies = [
      { jsonrpc: "2.0", id: 1, result: { capabilities: {} } },
      ...references.map(({ id }, index) => ({
        jsonrpc: "2.0",
        id,
        result: expected(input, schedule[index % schedule.length]!, uri),
      })),
      { jsonrpc: "2.0", id: WARMUP + SAMPLES + 2, result: null },
    ];
    const encode = (messages: unknown[]) => Buffer.concat(messages.map(frameMessage));
    const client = encode(requests),
      server = encode(replies);
    verifyWire(client, server, input, uri);
    for (const changed of [
      replies.slice(0, -1),
      [...replies, replies[1]!],
      [replies[0]!, replies[2]!, replies[1]!, ...replies.slice(3)],
      replies.map((reply, index) => (index === 1 ? { ...reply, result: [] } : reply)),
      [...replies, { jsonrpc: "2.0", id: 9999, method: "workspace/configuration", params: {} }],
    ])
      assert.throws(() => verifyWire(client, encode(changed), input, uri));
    assert.throws(() => verifyWire(client, server.subarray(0, -1), input, uri));
  }
});
