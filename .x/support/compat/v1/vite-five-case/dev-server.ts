import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** What Vite's client receives for an edit, reduced to the fields a user can see. */
export interface ViteUpdate {
  type: string;
  updates?: { type: string; path: string; acceptedPath: string }[];
  error?: ViteServedError;
}
export interface ViteServedError {
  plugin?: string;
  message: string;
  id?: string;
  frame?: string;
  loc?: { file?: string; line: number; column: number; index?: number };
}
export interface ViteServed {
  status: number;
  /** The module for a success; Vite's error payload for a failure. */
  code: string | null;
  error: ViteServedError | null;
}

interface DevServer {
  listen(): Promise<unknown>;
  close(): Promise<void>;
  httpServer: { address(): AddressInfo };
  config: { webSocketToken: string };
}

const served = (error: ViteServedError): ViteServedError => ({
  plugin: error.plugin,
  message: error.message,
  id: error.id,
  frame: error.frame,
  loc: error.loc,
});

/** Vite's error page embeds the payload the overlay shows. */
function errorPage(body: string): ViteServedError {
  const match = /const error = (\{.*\})\n/u.exec(body);
  assert.ok(match, "Vite's own error page");
  return served(JSON.parse(match[1]!) as ViteServedError);
}

export interface DevClient {
  request: (url: string) => Promise<ViteServed>;
  /** The first message from now that is accepted; the ones before it are dropped. */
  next: (accept: (message: ViteUpdate) => boolean) => Promise<ViteUpdate>;
  /** Saves the file and returns what the client hears of it. */
  save: (file: string, text: string) => Promise<ViteUpdate>;
  close: () => Promise<void>;
}

/** Starts the project's own Vite and connects one client to it, as a browser does. */
export async function openDevServer(root: string, logLevel = "silent"): Promise<DevClient> {
  const entry = createRequire(path.join(root, "package.json")).resolve("vite/package.json");
  const vite = (await import(
    pathToFileURL(path.join(path.dirname(entry), "dist/node/index.js")).href
  )) as { createServer(options: object): Promise<DevServer> };
  const server = await vite.createServer({
    root,
    configFile: path.join(root, "vite.config.mjs"),
    logLevel,
    server: { host: "127.0.0.1", port: 0 },
  });
  await server.listen();
  const { port } = server.httpServer.address();
  const messages: ViteUpdate[] = [];
  let arrived = () => {};
  const socket = new WebSocket(
    `ws://127.0.0.1:${port}/?token=${server.config.webSocketToken}`,
    "vite-hmr",
  );
  socket.addEventListener("message", ({ data }) => {
    const payload = JSON.parse(String(data)) as {
      type: string;
      updates?: { type: string; path: string; acceptedPath: string }[];
      err?: ViteServedError;
    };
    messages.push({
      type: payload.type,
      ...(payload.updates && {
        updates: payload.updates.map(({ type, path: file, acceptedPath }) => ({
          type,
          path: file,
          acceptedPath,
        })),
      }),
      ...(payload.err && { error: served(payload.err) }),
    });
    arrived();
  });
  const next: DevClient["next"] = async (accept) => {
    const deadline = Date.now() + 30_000;
    for (;;) {
      const index = messages.findIndex(accept);
      if (index >= 0) return messages.splice(0, index + 1).at(-1)!;
      assert.ok(Date.now() < deadline, `no Vite client message: ${JSON.stringify(messages)}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1_000);
        arrived = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  };
  const isEdit = ({ type }: ViteUpdate) => type === "update" || type === "full-reload";
  const client: DevClient = {
    next,
    async request(url) {
      const response = await fetch(`http://127.0.0.1:${port}${url}`, {
        headers: { accept: "*/*" },
      });
      const body = await response.text();
      return response.ok
        ? { status: response.status, code: body, error: null }
        : { status: response.status, code: null, error: errorPage(body) };
    },
    /**
     * Vite says nothing about when its watch of a newly loaded file has begun,
     * so an unheard save is repeated, as the author would press save again.
     */
    async save(file, text) {
      messages.length = 0;
      for (let attempt = 1; attempt <= 10; attempt++) {
        writeFileSync(file, text);
        const deadline = Date.now() + 5_000;
        while (Date.now() < deadline) {
          if (messages.some(isEdit)) return next(isEdit);
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      }
      return assert.fail(`Vite never noticed the edit of ${file}`);
    },
    async close() {
      socket.close();
      await server.close();
    },
  };
  try {
    await next(({ type }) => type === "connected");
  } catch (error) {
    await client.close();
    throw error;
  }
  return client;
}
