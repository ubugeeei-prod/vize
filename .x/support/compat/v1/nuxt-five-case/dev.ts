import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isEntrypoint } from "../../../command-runtime.ts";
import { ownServer } from "../owned-server.ts";

/** The page as a visitor gets it, and the component's module as the client gets it. */
export interface NuxtServed {
  page: { status: number; html: string | null; error: string | null };
  module: { status: number; code: string | null };
}
export interface NuxtSession {
  positive: NuxtServed;
  malformed: NuxtServed & {
    /** What the terminal says of the edit, with its place in the source. */
    report: string;
  };
  repaired: NuxtServed;
}

/** What the server rendered into the app's own element. */
export function rendered(document: string): string {
  const match = /<div id="__nuxt">(.*?)<\/div><div id="teleports">/su.exec(document);
  assert.ok(match, "Nuxt's own document");
  return match[1]!;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One running `nuxt dev`: load the page, break the component, repair it. */
export async function runNuxtSession(
  root: string,
  probe: string,
  url: string,
  malformed: string,
): Promise<NuxtSession> {
  const authored = readFileSync(probe, "utf8");
  const cli = path.join(root, "node_modules/nuxt/bin/nuxt.mjs");
  const server = spawn(
    process.execPath,
    [cli, "dev", "--no-fork", "--host", "127.0.0.1", "--port", "0"],
    { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
  );
  let log = "";
  ownServer(server, () => log);
  const closed = new Promise((resolve) => server.once("close", resolve));
  for (const stream of [server.stdout, server.stderr])
    stream.on("data", (chunk: Buffer) => (log += String(chunk)));
  /** Asks until the answer is the wanted one; `again` repeats an unheard save. */
  async function until<Value>(ask: () => Promise<Value | null>, again?: () => void) {
    const deadline = Date.now() + 90_000;
    for (let attempt = 1; Date.now() < deadline; attempt++) {
      assert.equal(server.exitCode, null, `nuxt dev ended: ${log}`);
      const value = await ask();
      if (value !== null) return value;
      if (attempt % 25 === 0) again?.();
      await delay(200);
    }
    return assert.fail(`no expected answer from nuxt dev: ${log}`);
  }
  try {
    const base = await until(() =>
      Promise.resolve(/http:\/\/127\.0\.0\.1:\d+/u.exec(log)?.[0] ?? null),
    );
    const page = async (status: number): Promise<NuxtServed["page"] | null> => {
      const response = await fetch(base, { headers: { accept: "text/html" } }).catch(() => null);
      if (response?.status !== status) return null;
      const body = await response.text();
      if (status === 200) return { status, html: rendered(body), error: null };
      // A tool gets the same failure as data.
      const failed = await fetch(base, { headers: { accept: "application/json" } });
      const { statusMessage, message } = (await failed.json()) as Record<string, string>;
      return { status: failed.status, html: null, error: `${statusMessage}: ${message}` };
    };
    // Nuxt answers a module that failed with 404 and shows the error on the page.
    const module = async (status: number): Promise<NuxtServed["module"] | null> => {
      const response = await fetch(`${base}/_nuxt${url}?t=${Date.now()}`);
      const body = await response.text();
      if (response.status !== status) return null;
      return { status, code: response.ok ? body : null };
    };
    const served = async (status: number, again?: () => void): Promise<NuxtServed> => ({
      page: await until(() => page(status), again),
      module: await until(() => module(status === 200 ? 200 : 404), again),
    });
    const positive = await served(200);
    // The component's address is the one its parent imports.
    const parent = await (await fetch(`${base}/_nuxt/App.vue`)).text();
    assert.ok(parent.includes(`from ${JSON.stringify(`/_nuxt${url}`)}`), parent);
    const save = (text: string) => writeFileSync(probe, text);
    save(malformed);
    const broken = await served(500, () => save(malformed));
    const terminal = (pattern: RegExp) =>
      until(() => Promise.resolve(pattern.exec(log)?.[1]?.replace(/\r/gu, "") ?? null));
    // The lead names the file as the watcher saw it, which may be by a link.
    const report = await terminal(
      /\[vize\] Re-compilation failed for .*?: (\[vize\] [^]*?)\n(?:\s*\n| +at )/u,
    );
    save(authored);
    const repaired = await served(200, () => save(authored));
    return { positive, malformed: { ...broken, report }, repaired };
  } finally {
    server.kill("SIGTERM");
    const force = setTimeout(() => server.kill("SIGKILL"), 10_000);
    await closed;
    clearTimeout(force);
  }
}

if (isEntrypoint(import.meta.url)) {
  const [root, probe, url, malformed, output] = process.argv.slice(2);
  assert.ok(root && probe && url && malformed && output);
  const session = await runNuxtSession(root, probe, url, readFileSync(malformed, "utf8"));
  writeFileSync(output, JSON.stringify(session), { flag: "wx" });
}
