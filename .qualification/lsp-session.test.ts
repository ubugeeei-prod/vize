import assert from "node:assert/strict";
import { chmodSync, copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Session } from "./lsp-session.ts";
async function withSession(
  mode: string,
  operation: (session: Session) => Promise<void>,
): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), "vize-lsp-protocol-control-"));
  const binary = join(root, "fake.ts");
  copyFileSync(fileURLToPath(new URL("./lsp-fake.ts", import.meta.url)), binary);
  chmodSync(binary, 0o755);
  writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
  writeFileSync(join(root, "mode"), mode);
  const session = new Session(binary, root, pathToFileURL(root).href);
  try {
    await operation(session);
  } finally {
    await session.kill();
    rmSync(root, { recursive: true, force: true });
  }
}
test("complete UTF-8 frames may split within a scalar", async () => {
  await withSession("valid", async (session) => {
    assert.equal(await session.request("unicode"), "雪🌸");
    await session.stop();
    await assert.rejects(session.request("after-close"), /closed/);
  });
});
test("server configuration requests preserve complete null answers", async () => {
  await withSession("valid", async (session) => {
    assert.deepEqual(await session.request("configuration"), { configured: true });
    await session.stop();
  });
});
test("RPC errors refuse rather than count as latency replies", async () => {
  await withSession("valid", async (session) => {
    await assert.rejects(session.request("error"), /known-rpc-error/);
    await session.stop();
  });
});
for (const [mode, expected] of [
  ["bad-header", /Content-Length/],
  ["bad-version", /2\.0/],
  ["bad-id", /response id/],
  ["config-error", /failed-config-admission/],
] as const) {
  test(`${mode} refuses before a sample can qualify`, async () => {
    await withSession(mode, async (session) => {
      await assert.rejects(session.request("initialize"), expected);
    });
  });
}
test("a duplicate response leaves the session permanently refused", async () => {
  await withSession("duplicate", async (session) => {
    assert.equal(await session.request("first"), null);
    await new Promise<void>((resolve) => setImmediate(resolve));
    await assert.rejects(session.request("after"), /response id/);
  });
});
test("a historical empty notification cannot acknowledge a later close", async () => {
  await withSession("old-empty", async (session) => {
    await session.request("initialize");
    const watermark = session.watermark();
    session.notify("textDocument/didClose", { textDocument: { uri: "file:///fixture.vue" } });
    await assert.rejects(
      session.waitFor("textDocument/publishDiagnostics", () => true, watermark, 100),
      /Timed out/,
    );
    await session.stop();
  });
});
test("a complete post-watermark notification acknowledges close", async () => {
  await withSession("close-ack", async (session) => {
    await session.request("initialize");
    const watermark = session.watermark();
    session.notify("textDocument/didClose", { textDocument: { uri: "file:///fixture.vue" } });
    assert.deepEqual(
      await session.waitFor("textDocument/publishDiagnostics", () => true, watermark),
      { uri: "file:///fixture.vue", diagnostics: [] },
    );
    await session.stop();
  });
});
test("normal EOF refuses a truncated trailing frame", async () => {
  await withSession("truncated-tail", async (session) => {
    await session.request("initialize");
    await assert.rejects(session.stop(), /protocol failed|truncated/);
  });
});
test("normal EOF refuses outstanding notification waiters", async () => {
  await withSession("valid", async (session) => {
    const waiting = assert.rejects(
      session.waitFor("never", () => true),
      /outstanding/,
    );
    await assert.rejects(session.stop(), /protocol failed|outstanding/);
    await waiting;
  });
});
