import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isEntrypoint } from "../../../command-runtime.ts";
import { rendered } from "./page.ts";
import type { Nuxt2Compiled } from "./project.ts";

/** The page as a visitor gets it, and what each bundle's compilation reported. */
export interface Nuxt2Served {
  status: number;
  html: string;
  compiled: { name: string; errors: string[] }[];
}
export interface Nuxt2Session {
  positive: Nuxt2Served;
  malformed: Nuxt2Served;
  repaired: Nuxt2Served;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One running `nuxt dev`: load the page, break the component, repair it. */
export async function runNuxt2Session(
  root: string,
  probe: string,
  malformed: string,
): Promise<Nuxt2Session> {
  const authored = readFileSync(probe, "utf8");
  const report = process.env.V1_NUXT_REPORT;
  assert.ok(report);
  const cli = path.join(root, "node_modules/nuxt/bin/nuxt.js");
  const server = spawn(process.execPath, [cli, "dev", "--hostname", "127.0.0.1", "--port", "0"], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  const closed = new Promise((resolve) => server.once("close", resolve));
  for (const stream of [server.stdout, server.stderr])
    stream.on("data", (chunk: Buffer) => (log += String(chunk)));
  const stop = async () => {
    server.kill("SIGTERM");
    const force = setTimeout(() => server.kill("SIGKILL"), 10_000);
    await closed;
    clearTimeout(force);
  };
  // The worker's timeout ends this process by signal, which skips `finally`.
  const interrupted = () =>
    void stop().then(() => {
      console.error(`nuxt dev was stopped by SIGTERM: ${log}`);
      process.exit(1);
    });
  process.once("SIGTERM", interrupted);
  const compilations = () =>
    existsSync(report)
      ? readFileSync(report, "utf8")
          .split("\n")
          .slice(0, -1)
          .map((line) => JSON.parse(line) as Nuxt2Compiled)
      : [];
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
    return assert.fail(
      `no expected answer from nuxt dev: ${log}${JSON.stringify(compilations().map(({ name, errors }) => ({ name, errors })))}`,
    );
  }
  try {
    /** The first compilation of each bundle after `from` that failed, or did not. */
    const finished = (from: number, failed: boolean) => {
      const later = compilations().slice(from);
      const seen = ["client", "server"].map((name) =>
        later.find((row) => row.name === name && row.errors.length > 0 === failed),
      );
      return seen.every((row) => row !== undefined)
        ? seen.map(({ name, errors }) => ({ name, errors }))
        : null;
    };
    const compiled = (from: number, failed: boolean, again?: () => void) =>
      until(() => Promise.resolve(finished(from, failed)), again);
    const page = async (base: string, wanted: (html: string) => boolean) =>
      until(async () => {
        const response = await fetch(base, { headers: { accept: "text/html" } }).catch(() => null);
        const body = await response?.text();
        if (!body?.includes("window.__NUXT__")) return null;
        const html = rendered(body);
        return wanted(html) ? { status: response!.status, html } : null;
      });

    const first = await compiled(0, false);
    const port = await until(() =>
      Promise.resolve(existsSync(`${report}.port`) ? readFileSync(`${report}.port`, "utf8") : null),
    );
    const base = `http://127.0.0.1:${port}`;
    const shown = await page(base, (html) => html.includes("<button"));
    let from = compilations().length;
    const save = (text: string) => writeFileSync(probe, text);
    save(malformed);
    const refused = await compiled(from, true, () => save(malformed));
    const broken = await page(base, (html) => html !== shown.html);
    from = compilations().length;
    save(authored);
    const clean = await compiled(from, false, () => save(authored));
    const repaired = await page(base, (html) => html !== broken.html);
    return {
      positive: { ...shown, compiled: first },
      malformed: { ...broken, compiled: refused },
      repaired: { ...repaired, compiled: clean },
    };
  } finally {
    await stop();
    process.off("SIGTERM", interrupted);
  }
}

if (isEntrypoint(import.meta.url)) {
  const [root, probe, malformed, output] = process.argv.slice(2);
  assert.ok(root && probe && malformed && output);
  const session = await runNuxt2Session(root, probe, readFileSync(malformed, "utf8"));
  writeFileSync(output, JSON.stringify(session), { flag: "wx" });
}
