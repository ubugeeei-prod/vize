import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isEntrypoint } from "../../../command-runtime.ts";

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
  /** The probe's module for a success; Vite's error payload for a failure. */
  code: string | null;
  error: ViteServedError | null;
}
export interface ViteSession {
  loaded: string[];
  probe: string;
  positive: ViteServed;
  malformed: { message: ViteUpdate; served: ViteServed; overlay: ViteUpdate };
  repaired: { message: ViteUpdate; served: ViteServed };
  closed: true;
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

/** One running dev server and one connected client: serve, break the file, repair it. */
export async function runViteSession(
  root: string,
  probe: string,
  malformed: string,
  repaired: string,
): Promise<ViteSession> {
  const entry = createRequire(path.join(root, "package.json")).resolve("vite/package.json");
  const vite = (await import(
    pathToFileURL(path.join(path.dirname(entry), "dist/node/index.js")).href
  )) as { createServer(options: object): Promise<DevServer> };
  const server = await vite.createServer({
    root,
    configFile: path.join(root, "vite.config.mjs"),
    logLevel: "silent",
    server: { host: "127.0.0.1", port: 0 },
  });
  await server.listen();
  const { port } = server.httpServer.address();
  const base = `http://127.0.0.1:${port}`;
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
  const next = async (accept: (message: ViteUpdate) => boolean): Promise<ViteUpdate> => {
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

  async function request(url: string): Promise<ViteServed> {
    const response = await fetch(base + url, { headers: { accept: "*/*" } });
    const body = await response.text();
    return response.ok
      ? { status: response.status, code: body, error: null }
      : { status: response.status, code: null, error: errorPage(body) };
  }

  const isEdit = ({ type }: ViteUpdate) => type === "update" || type === "full-reload";
  /**
   * Save `text` and return what the client hears. Vite says nothing about when
   * its watch of a newly loaded file has begun, so an unheard save is repeated,
   * as the author would press save again.
   */
  async function save(text: string): Promise<ViteUpdate> {
    messages.length = 0;
    for (let attempt = 1; attempt <= 10; attempt++) {
      writeFileSync(probe, text);
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline) {
        if (messages.some(isEdit)) return next(isEdit);
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }
    return assert.fail(`Vite never noticed the edit of ${probe}`);
  }

  try {
    await next(({ type }) => type === "connected");
    // Follow the page's own module graph, as the browser does.
    const loaded: string[] = [];
    let served: ViteServed | undefined;
    let probeUrl = "";
    async function load(url: string): Promise<void> {
      if (loaded.includes(url)) return;
      loaded.push(url);
      const result = await request(url);
      assert.equal(result.status, 200, `${url}: ${result.error?.message}`);
      if (/\/Probe\.[a-z]+$/u.test(url)) {
        probeUrl = url;
        served = result;
      }
      for (const match of result.code!.matchAll(/(?:from|import) "(\/[^"]+)"/gu))
        if (!/^\/(?:@vite\/|node_modules\/|@id\/__x00__plugin-)/u.test(match[1]!))
          await load(match[1]!);
    }
    const page = await request("/");
    const script = /<script type="module" src="(\/src\/[^"]+)"/u.exec(page.code!);
    assert.ok(script, "the served page names its entry");
    await load(script[1]!);
    assert.ok(served, "the page must load the probe");
    const positive = served;

    // The client is told to fetch the edit; the failed fetch then raises its overlay.
    const broken = await save(malformed);
    const failed = await request(`${probeUrl}?t=${Date.now()}`);
    const overlay = await next(({ type }) => type === "error");
    const updated = await save(repaired);
    const restored = await request(`${probeUrl}?t=${Date.now()}`);
    return {
      loaded,
      probe: probeUrl,
      positive,
      malformed: { message: broken, served: failed, overlay },
      repaired: { message: updated, served: restored },
      closed: true,
    };
  } finally {
    socket.close();
    await server.close();
  }
}

async function main(): Promise<void> {
  const [root, probe, malformed, output] = process.argv.slice(2);
  assert.ok(root && probe && malformed && output);
  const session = await runViteSession(
    root,
    probe,
    readFileSync(malformed, "utf8"),
    readFileSync(probe, "utf8"),
  );
  writeFileSync(output, JSON.stringify(session), { flag: "wx" });
}

if (isEntrypoint(import.meta.url)) await main();
