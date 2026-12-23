import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { isEntrypoint } from "../../../command-runtime.ts";
import { hydrationWindow, type NuxtPage } from "../nuxt-five-case/page.ts";

/** What the server rendered into the page's own layout. */
export function rendered(document: string): string {
  const match = /<div id="__layout">([^]*?)<\/div><\/div><script>window\.__NUXT__/u.exec(document);
  assert.ok(match, `Nuxt's own document: ${document}`);
  return match[1]!;
}

/** Start the built server, ask it for the page once, and stop it. */
async function serve(root: string): Promise<string> {
  const directory = mkdtempSync(path.join(tmpdir(), "n2-"));
  const socketPath = path.join(directory, "s");
  const server = spawn(
    process.execPath,
    [path.join(root, "node_modules/nuxt/bin/nuxt.js"), "start", "--unix-socket", socketPath],
    { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
  );
  let log = "";
  const closed = new Promise((resolve) => server.once("close", resolve));
  for (const stream of [server.stdout, server.stderr])
    stream.on("data", (chunk: Buffer) => (log += String(chunk)));
  // The worker's timeout ends this process by signal, which skips `finally`.
  const interrupted = () => {
    server.kill("SIGKILL");
    console.error(`nuxt start was stopped by SIGTERM: ${log}`);
    process.exit(1);
  };
  process.once("SIGTERM", interrupted);
  try {
    // A CI host gets no banner; the server creates its socket when it listens.
    while (!existsSync(socketPath)) {
      assert.equal(server.exitCode, null, `the built server ended: ${log}`);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return await new Promise<string>((resolve, reject) => {
      get({ socketPath, path: "/", headers: { accept: "text/html" } }, (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => (body += chunk));
        response.on("end", () =>
          response.statusCode === 200 ? resolve(body) : reject(new Error(body + log)),
        );
      }).on("error", reject);
    });
  } finally {
    server.kill();
    await closed;
    process.off("SIGTERM", interrupted);
    rmSync(directory, { recursive: true, force: true });
  }
}

/** Serve the built page, hydrate it in a DOM, click once, then destroy the app. */
export async function runNuxt2Page(runtime: string, root: string): Promise<NuxtPage> {
  const html = await serve(root);
  const server = rendered(html);
  const css = [...html.matchAll(/<style[^>]*>([^]*?)<\/style>/gu)]
    .flatMap(([, text]) => text!.split("\n"))
    // Nuxt styles its own progress bar.
    .filter((line) => !line.startsWith(".nuxt-progress"))
    .join("\n");
  const files = [...html.matchAll(/<script src="\/_nuxt\/([^"]+)" defer>/gu)].map(([, file]) =>
    readFileSync(path.join(root, ".nuxt/dist/client", file!), "utf8"),
  );
  assert.ok(files.length > 0, "the served page names its scripts");

  const window = hydrationWindow(runtime, html);
  const warnings: string[] = [];
  for (const level of ["warn", "error"] as const)
    console[level] = (...args: unknown[]) =>
      void warnings.push(
        args.map((value) => (value instanceof Error ? value.stack : value)).join(" "),
      );
  const layout = () => window.document.querySelector("#__layout")!;
  const button = () => {
    const found = window.document.querySelector("#__layout button");
    assert.ok(found, `the page shows its button: ${layout().innerHTML}\n${warnings.join("\n")}`);
    return found;
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 25));
  for (const [, script] of html.matchAll(/<script>([^]*?)<\/script>/gu)) (0, eval)(script!);
  for (const script of files) (0, eval)(script);
  const nuxt = () => Reflect.get(globalThis, "$nuxt") as { $destroy(): void } | undefined;
  for (let turn = 0; turn < 200 && !nuxt(); turn++) await settle();
  const app = nuxt();
  assert.ok(app, "the page's own scripts start the app");
  await settle();
  const mounted = layout().innerHTML;
  button().click();
  await settle();
  const clicked = layout().innerHTML;
  // Vue 2 leaves the markup of a destroyed app, which no longer answers.
  app.$destroy();
  button().click();
  await settle();
  return { server, css, mounted, clicked, unmounted: layout().innerHTML, warnings };
}

if (isEntrypoint(import.meta.url)) {
  const [runtime, root, output] = process.argv.slice(2);
  assert.ok(runtime && root && output);
  writeFileSync(output, JSON.stringify(await runNuxt2Page(runtime, root)), { flag: "wx" });
  // Nuxt's client keeps timers for a page that would stay open.
  process.exit(0);
}
