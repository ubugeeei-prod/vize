import assert from "node:assert/strict";
import { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { captureLiveTransport } from "../../tools/support/compat/nuxt/live-edits-transport.ts";
import { runEdits } from "../../tools/support/compat/nuxt/live-edits-steps.ts";
import { cohorts } from "../../tools/support/compat/nuxt/live-edits-hosts.ts";
import type { DevelopmentHost } from "../../tools/support/compat/nuxt/live-edits-hosts.ts";
import type { Browser, Page } from "../../tools/support/compat/nuxt/host-types.ts";

const leaf = "http://127.0.0.1:3000/components/LiveLeaf.vue";
const sha = (body: string) => createHash("sha256").update(body).digest("hex");
const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), "nuxt-transport-"));
const packet = (directory: string) =>
  JSON.parse(fs.readFileSync(path.join(directory, "transport.json"), "utf8"));

test("transport retains complete frames and module bytes and removes the WebSocket token", async () => {
  const directory = temporary();
  try {
    const page = new EventEmitter();
    const retain = captureLiveTransport(page as unknown as Page, directory);
    const socket = Object.assign(new EventEmitter(), {
      url: () => "ws://user:password@127.0.0.1:3000/?token=secret&transport=websocket",
    });
    page.emit("websocket", socket);
    socket.emit("framereceived", { payload: '{"type":"update"}' });
    page.emit("response", { url: () => leaf, status: () => 200, text: async () => "module-body" });
    await retain(true);
    const saved = packet(directory);
    assert.equal(saved.frames[0].url, "ws://127.0.0.1:3000/?transport=websocket");
    assert.equal(saved.frames[0].payload, '{"type":"update"}');
    assert.equal(saved.frames[0].sha256, sha('{"type":"update"}'));
    assert.equal(saved.modules[0].body, "module-body");
    assert.equal(saved.modules[0].bytes, Buffer.byteLength("module-body"));
    assert.equal(saved.modules[0].sha256, sha("module-body"));
    assert.equal(saved.omittedFrames, 0);
    assert.equal(saved.omittedModules, 0);
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});

test("an error outside an edit step retains diagnostics without waiting forever for a body", async () => {
  const directory = temporary();
  const page = new EventEmitter();
  const original = new Error("host assertion outside step");
  const host: DevelopmentHost = {
    server: new ChildProcess(),
    log: path.join(directory, "server.log"),
    origin: "http://127.0.0.1:3000",
    running() {
      page.emit("response", {
        url: () => leaf,
        status: () => 200,
        text: () => new Promise<string>(() => undefined),
      });
      throw original;
    },
  };
  const browser = { newPage: async () => page as unknown as Page } as Browser;
  const started = performance.now();
  try {
    await assert.rejects(
      runEdits(cohorts[0]!, directory, host, browser, directory),
      (error) => error === original,
    );
    assert.ok(
      performance.now() - started < 5_000,
      "a stalled body cannot consume the workflow timeout",
    );
    assert.deepEqual(packet(directory).modules, [{ url: leaf, error: "Module read timed out" }]);
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});

test("a failed diagnostic write preserves the original edit error", async (context) => {
  const directory = temporary();
  const original = new Error("original host error");
  const page = new EventEmitter();
  const warnings = context.mock.method(console, "warn", () => undefined);
  const host: DevelopmentHost = {
    server: new ChildProcess(),
    log: path.join(directory, "server.log"),
    origin: leaf,
    running() {
      throw original;
    },
  };
  const browser = { newPage: async () => page as unknown as Page } as Browser;
  try {
    const absent = path.join(directory, "absent");
    await assert.rejects(
      runEdits(cohorts[0]!, directory, host, browser, absent),
      (error) => error === original,
    );
    assert.equal(warnings.mock.callCount(), 1);
    assert.equal(warnings.mock.calls[0]!.arguments[0], "Failed to retain live-edit transport");
  } finally {
    fs.rmSync(directory, { recursive: true });
  }
});
