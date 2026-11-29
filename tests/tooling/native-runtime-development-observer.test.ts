import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { Duplex } from "node:stream";
import { setTimeout as pause } from "node:timers/promises";
import { test, type TestContext } from "node:test";
import { observeDevelopmentNotifications } from "../../tools/ci/workflows/06-native-runtime/scripts/development-observer.ts";

/** Inert RFC6455 peer; no SDK build or rendering qualification is claimed. */
async function fixture(t: TestContext, frame: string, client = 'const wsToken = "fixture-token";') {
  const sockets = new Set<Duplex>();
  let upgrades = 0;
  const server = createServer((request, response) => {
    assert.equal(request.url, "/@vite/client");
    response.setHeader("Content-Type", "text/javascript");
    response.end(client);
  });
  server.on("upgrade", (request, socket) => {
    upgrades++;
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    const address = new URL(request.url!, "http://127.0.0.1");
    assert.equal(address.searchParams.get("token"), "fixture-token");
    assert.equal(request.headers["sec-websocket-protocol"], "vite-hmr");
    const accept = createHash("sha1")
      .update(request.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
      .digest("base64");
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Protocol: vite-hmr\r\nSec-WebSocket-Accept: " +
        accept +
        "\r\n\r\n",
    );
    const payload = Buffer.from(frame);
    assert(payload.length < 126);
    socket.write(Buffer.concat([Buffer.from([0x81, payload.length]), payload]));
    socket.on("data", (data: Buffer) => {
      if ((data[0]! & 0x0f) === 8) socket.end(Buffer.from([0x88, 0]));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert(address && typeof address !== "string");
  return { origin: `http://127.0.0.1:${address.port}/`, upgrades: () => upgrades };
}
const until = async (observed: () => boolean) => {
  const deadline = Date.now() + 2_000;
  while (!observed()) {
    assert(Date.now() < deadline);
    await pause(10);
  }
};

void test("the observer authenticates the actual public client and receives wire packets", async (t) => {
  const expected = { type: "custom", event: "vize:rerender", data: { registered: true } };
  const peer = await fixture(t, JSON.stringify(expected));
  const packets: unknown[] = [];
  const observer = await observeDevelopmentNotifications(peer.origin, (packet) =>
    packets.push(packet),
  );
  t.after(() => observer.close());
  await until(() => packets.length === 1);
  observer.check();
  assert.deepEqual(packets, [expected]);
  assert.equal(peer.upgrades(), 1);
});

void test("a missing served-client token and noncanonical host cannot open an observer", async (t) => {
  const peer = await fixture(t, "{}", "export const unrelated = true;");
  await assert.rejects(() => observeDevelopmentNotifications(peer.origin, () => {}));
  assert.equal(peer.upgrades(), 0);
  await assert.rejects(() =>
    observeDevelopmentNotifications(peer.origin.replace("127.0.0.1", "localhost"), () => {}),
  );
});

void test("malformed actual wire data is retained as a failing observation", async (t) => {
  const peer = await fixture(t, "{broken");
  const observer = await observeDevelopmentNotifications(peer.origin, () => {});
  t.after(() => observer.close());
  await until(() => {
    try {
      observer.check();
      return false;
    } catch {
      return true;
    }
  });
  assert.throws(() => observer.check(), SyntaxError);
});
