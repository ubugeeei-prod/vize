import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isEntrypoint } from "../../../command-runtime.ts";
import { ownServer } from "../owned-server.ts";
import type { VitePage } from "../vite-five-case/page.ts";
import { rendered } from "./dev.ts";

export interface NuxtPage extends VitePage {
  /** The server's HTML for the app, before any script runs. */
  server: string;
  /** The styles that the server put into the document. */
  css: string;
}

interface PageElement {
  innerHTML: string;
  click(): void;
}
type PageWindow = Record<string, unknown> & {
  document: {
    documentElement: PageElement;
    querySelector(selector: string): PageElement | null;
  };
};

const CLASSES = [
  "Comment",
  "CustomEvent",
  "DocumentFragment",
  "Element",
  "Event",
  "HTMLElement",
  "MathMLElement",
  "MouseEvent",
  "MutationObserver",
  "Node",
  "SVGElement",
  "Text",
];
const VALUES = ["document", "navigator", "location", "history"];
const FUNCTIONS = [
  "addEventListener",
  "cancelAnimationFrame",
  "dispatchEvent",
  "getComputedStyle",
  "removeEventListener",
  "requestAnimationFrame",
];

/** Start the built server, ask it for the page once, and stop it. */
async function serve(root: string): Promise<string> {
  const directory = mkdtempSync(path.join(tmpdir(), "nx-"));
  const socketPath = path.join(directory, "s");
  const server = spawn(process.execPath, [path.join(root, ".output/server/index.mjs")], {
    env: { ...process.env, NITRO_UNIX_SOCKET: socketPath },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  ownServer(server, () => log);
  const closed = new Promise((resolve) => server.once("close", resolve));
  const listening = new Promise<void>((resolve, reject) => {
    for (const stream of [server.stdout, server.stderr])
      stream.on("data", (chunk: Buffer) => {
        log += String(chunk);
        if (log.includes("Listening on")) resolve();
      });
    server.once("exit", () => reject(new Error(`the built server ended: ${log}`)));
  });
  try {
    await listening;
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
    rmSync(directory, { recursive: true, force: true });
  }
}

/** A window with the served document in it, whose names this process then answers to. */
export function hydrationWindow(runtime: string, html: string): PageWindow {
  const require = createRequire(path.join(runtime, "package.json"));
  const { Window } = require("happy-dom") as { Window: new (options: object) => PageWindow };
  const window = new Window({ url: "http://localhost/" });
  const define = (key: string, value: unknown) =>
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  for (const key of [...CLASSES, ...VALUES]) define(key, window[key]);
  for (const key of FUNCTIONS) define(key, (window[key] as () => unknown).bind(window));
  define("window", globalThis);
  define("self", globalThis);
  // Styles and scripts are taken from the document here, not loaded by the DOM.
  window.document.documentElement.innerHTML = html
    .replace(/^<!DOCTYPE html>\s*<html[^>]*>|<\/html>\s*$/gu, "")
    .replace(/<script (?:type="module"|src=)[^]*?<\/script>|<link[^>]*>/gu, "");
  return window;
}

/** Serve the built page, hydrate it in a DOM, click once, then unmount. */
export async function runNuxtPage(runtime: string, root: string): Promise<NuxtPage> {
  const html = await serve(root);
  const server = rendered(html);
  const css = [...html.matchAll(/<style>([^]*?)<\/style>/gu)].map(([, text]) => text).join("\n");
  const entry = /<script type="module" src="(\/_nuxt\/[^"]+)"/u.exec(html)?.[1];
  assert.ok(entry, "the served page names its entry");

  const window = hydrationWindow(runtime, html);
  for (const [, script] of html.matchAll(/<script>([^]*?)<\/script>/gu)) (0, eval)(script!);

  const warnings: string[] = [];
  for (const level of ["warn", "error"] as const)
    console[level] = (...args: unknown[]) => void warnings.push(args.map(String).join(" "));
  const app = () => window.document.querySelector("#__nuxt")!;
  const until = async (done: () => boolean) => {
    for (let turn = 0; turn < 200 && !done(); turn++)
      await new Promise((resolve) => setTimeout(resolve, 25));
  };
  await import(pathToFileURL(path.join(root, ".output/public", entry)).href);
  const vue = () => Reflect.get(app(), "__vue_app__") as { unmount(): void } | undefined;
  await until(() => vue() !== undefined);
  const mounted = app().innerHTML;
  // The click only counts once hydration has attached the listener.
  await until(() => {
    if (app().innerHTML === mounted) window.document.querySelector("#__nuxt button")!.click();
    return app().innerHTML !== mounted;
  });
  await new Promise((resolve) => setTimeout(resolve, 25));
  const clicked = app().innerHTML;
  vue()!.unmount();
  return { server, css, mounted, clicked, unmounted: app().innerHTML, warnings };
}

if (isEntrypoint(import.meta.url)) {
  const [runtime, root, output] = process.argv.slice(2);
  assert.ok(runtime && root && output);
  writeFileSync(output, JSON.stringify(await runNuxtPage(runtime, root)), { flag: "wx" });
  // Nuxt's client keeps timers for a page that would stay open.
  process.exit(0);
}
