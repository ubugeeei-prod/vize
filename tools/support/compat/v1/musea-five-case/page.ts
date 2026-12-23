import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isEntrypoint } from "../../../command-runtime.ts";

export interface MuseaPreview {
  mounted: string;
  clicked: string;
  /** The colour that the art's scoped style gives its own element. */
  color: string | null;
  warnings: string[];
}

interface PageElement {
  innerHTML: string;
  click(): void;
}
interface PageLink {
  tagName: string;
  rel: string;
  href: string;
  textContent: string;
  dispatchEvent(event: unknown): boolean;
}
interface PageWindow extends Record<string, unknown> {
  Event: new (type: string) => unknown;
  getComputedStyle(element: PageElement): { color: string };
  document: {
    head: { appendChild(node: PageLink): PageLink };
    write(html: string): void;
    createElement(name: string): PageLink;
    querySelector(selector: string): PageElement | null;
  };
}

const GLOBALS = [
  "document",
  "navigator",
  "location",
  "Node",
  "Element",
  "HTMLElement",
  "SVGElement",
  "MathMLElement",
  "Text",
  "Comment",
  "DocumentFragment",
  "Event",
  "MouseEvent",
  "CustomEvent",
  "MutationObserver",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
];

/** Open one preview page of the static gallery, let it load its variant, and click. */
export async function openMuseaPreview(
  runtime: string,
  dist: string,
  preview: string,
): Promise<MuseaPreview> {
  const require = createRequire(path.join(runtime, "package.json"));
  const { Window } = require("happy-dom") as {
    Window: new (options: { url: string }) => PageWindow;
  };
  const window = new Window({ url: `http://localhost${preview}` });
  for (const key of GLOBALS)
    Object.defineProperty(globalThis, key, {
      value: window[key],
      configurable: true,
      writable: true,
    });
  Object.defineProperty(globalThis, "window", {
    value: window,
    configurable: true,
    writable: true,
  });
  const { document } = window;
  const file = path.join(dist, preview);
  const html = readFileSync(file, "utf8");
  const script = /<script type="module">([^]*?)<\/script>/u.exec(html);
  assert.ok(script, "Musea's own preview page");
  document.write(html.replace(script[0], ""));
  // The DOM fetches nothing, so the built stylesheet comes from its file.
  const append = document.head.appendChild.bind(document.head);
  document.head.appendChild = (node) => {
    if (node.tagName !== "LINK") return append(node);
    if (node.rel === "stylesheet") {
      const style = document.createElement("style");
      style.textContent = readFileSync(path.join(dist, new URL(node.href).pathname), "utf8");
      append(style);
    }
    queueMicrotask(() => node.dispatchEvent(new window.Event("load")));
    return node;
  };
  const warnings: string[] = [];
  const report = (...args: unknown[]) => void warnings.push(args.map(String).join(" "));
  Object.assign(console, { log: () => {}, info: () => {}, warn: report, error: report });
  const app = document.querySelector("#app")!;
  // The page's inline module, at the page's own place so that its imports resolve.
  const module = file.replace(/\.html$/u, ".mjs");
  writeFileSync(module, script[1]!, { flag: "wx" });
  await import(pathToFileURL(module).href);
  const deadline = Date.now() + 30_000;
  while (app.innerHTML.includes("musea-loading") && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 20));
  // Vue flushes an update in a microtask; a timer turn is after all of them.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  await settle();
  const mounted = app.innerHTML;
  const styled = document.querySelector(".art");
  const color = styled && window.getComputedStyle(styled).color;
  document.querySelector("#app button")?.click();
  await settle();
  return { mounted, clicked: app.innerHTML, color, warnings };
}

if (isEntrypoint(import.meta.url)) {
  const [runtime, dist, preview, output] = process.argv.slice(2);
  assert.ok(runtime && dist && preview && output);
  const opened = await openMuseaPreview(runtime, dist, preview);
  writeFileSync(output, JSON.stringify(opened), { flag: "wx" });
  process.exit(0);
}
