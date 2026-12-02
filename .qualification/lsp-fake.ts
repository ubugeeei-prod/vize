#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const mode = readFileSync("mode", "utf8").trim();
let buffer = Buffer.alloc(0);
let waitingId: number | undefined;
function frame(value: object): Buffer {
  const body = Buffer.from(JSON.stringify(value));
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
}
function send(value: object): void {
  process.stdout.write(frame(value));
}
process.stdin.on("data", (chunk: Buffer) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const boundary = buffer.indexOf("\r\n\r\n");
    if (boundary < 0) return;
    const match = /Content-Length:\s*(\d+)/i.exec(buffer.subarray(0, boundary).toString());
    assert.ok(match);
    const end = boundary + 4 + Number(match[1]);
    if (buffer.length < end) return;
    const value: unknown = JSON.parse(buffer.subarray(boundary + 4, end).toString());
    assert.ok(value !== null && typeof value === "object");
    const message = value as Record<string, unknown>;
    buffer = buffer.subarray(end);
    if (message.method === "exit") {
      if (mode === "truncated-tail")
        process.stdout.write("Content-Length: 5\r\n\r\n{", () => process.exit(0));
      else process.exit(0);
      continue;
    }
    if (message.method === "textDocument/didClose") {
      if (mode === "close-ack")
        send({
          jsonrpc: "2.0",
          method: "textDocument/publishDiagnostics",
          params: { uri: "file:///fixture.vue", diagnostics: [] },
        });
      continue;
    }
    if (message.method === "shutdown") {
      send({ jsonrpc: "2.0", id: message.id, result: null });
      continue;
    }
    if (message.id === 99 && message.method === undefined) {
      assert.deepEqual(message.result, [null, null]);
      send({ jsonrpc: "2.0", id: waitingId, result: { configured: true } });
      continue;
    }
    assert.equal(typeof message.id, "number");
    const id = message.id as number;
    if (mode === "old-empty" || mode === "close-ack") {
      send({
        jsonrpc: "2.0",
        method: "textDocument/publishDiagnostics",
        params: { uri: "file:///fixture.vue", diagnostics: [] },
      });
      send({ jsonrpc: "2.0", id, result: null });
    } else if (mode === "bad-header") process.stdout.write("Content-Length: nope\r\n\r\n{}");
    else if (mode === "bad-version") send({ jsonrpc: "1.0", id, result: null });
    else if (mode === "bad-id") send({ jsonrpc: "2.0", id: id + 1000, result: null });
    else if (mode === "config-error")
      send({
        jsonrpc: "2.0",
        method: "window/logMessage",
        params: { type: 1, message: "failed-config-admission" },
      });
    else if (mode === "duplicate")
      process.stdout.write(
        Buffer.concat([
          frame({ jsonrpc: "2.0", id, result: null }),
          frame({ jsonrpc: "2.0", id, result: null }),
        ]),
      );
    else if (message.method === "configuration") {
      waitingId = id;
      send({
        jsonrpc: "2.0",
        id: 99,
        method: "workspace/configuration",
        params: { items: [{}, {}] },
      });
    } else if (message.method === "error")
      send({ jsonrpc: "2.0", id, error: { code: -32000, message: "known-rpc-error" } });
    else {
      const response = frame({ jsonrpc: "2.0", id, result: "雪🌸" });
      const split = response.length - 3;
      process.stdout.write(response.subarray(0, split));
      setTimeout(() => process.stdout.write(response.subarray(split)), 1);
    }
  }
});
