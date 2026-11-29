import assert from "node:assert/strict";

/** Observes the actual public HMR transport, independently of SDK server internals. */
export async function observeDevelopmentNotifications(
  origin: string,
  observe: (packet: unknown) => void,
) {
  const address = new URL(origin);
  assert.equal(address.protocol, "http:");
  assert.equal(address.hostname, "127.0.0.1");
  assert.equal(address.pathname, "/");
  assert.equal(address.search, "");
  assert.equal(address.hash, "");
  assert.equal(address.username, "");
  assert.equal(address.password, "");
  const response = await fetch(new URL("@vite/client", address), {
    signal: AbortSignal.timeout(10_000),
  });
  assert(response.ok, "actual installed HMR client must be served");
  const source = await response.text();
  assert(source.length <= 1024 * 1024, "bounded actual HMR client required");
  const match = /\bconst\s+wsToken\s*=\s*("(?:[^"\\]|\\.)*")\s*;/u.exec(source);
  assert(match, "the served client must identify its authenticated WebSocket");
  const token: unknown = JSON.parse(match[1]!);
  assert(typeof token === "string" && token.length > 0 && token.length <= 1024);
  address.protocol = "ws:";
  address.searchParams.set("token", token);
  const socket = new WebSocket(address, "vite-hmr");
  let failure: unknown;
  socket.addEventListener("message", (event) => {
    try {
      assert.equal(typeof event.data, "string", "actual HMR text packets required");
      observe(JSON.parse(event.data as string));
    } catch (cause) {
      failure = cause;
    }
  });
  socket.addEventListener("error", () => {
    failure ??= new Error("HMR WebSocket failed");
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("HMR WebSocket did not open")), 10_000);
      socket.addEventListener(
        "open",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
      socket.addEventListener(
        "error",
        () => {
          clearTimeout(timer);
          reject(new Error("HMR WebSocket did not open"));
        },
        { once: true },
      );
    });
  } catch (cause) {
    socket.close();
    throw cause;
  }
  return {
    close() {
      socket.close();
    },
    check() {
      if (failure) throw failure;
      assert.equal(socket.readyState, WebSocket.OPEN, "actual HMR transport must remain connected");
    },
  };
}
