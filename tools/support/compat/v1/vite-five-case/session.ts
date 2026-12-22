import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { isEntrypoint } from "../../../command-runtime.ts";
import { openDevServer, type ViteServed, type ViteUpdate } from "./dev-server.ts";

export type { ViteServed, ViteServedError, ViteUpdate } from "./dev-server.ts";

export interface ViteSession {
  loaded: string[];
  probe: string;
  positive: ViteServed;
  malformed: { message: ViteUpdate; served: ViteServed; overlay: ViteUpdate };
  repaired: { message: ViteUpdate; served: ViteServed };
  closed: true;
}

/** One running dev server and one connected client: serve, break the file, repair it. */
export async function runViteSession(
  root: string,
  probe: string,
  malformed: string,
  repaired: string,
): Promise<ViteSession> {
  const { request, next, save, close } = await openDevServer(root);
  try {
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
    const broken = await save(probe, malformed);
    const failed = await request(`${probeUrl}?t=${Date.now()}`);
    const overlay = await next(({ type }) => type === "error");
    const updated = await save(probe, repaired);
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
    await close();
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
