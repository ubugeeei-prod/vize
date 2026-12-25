import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isEntrypoint } from "../../../command-runtime.ts";

export interface VitePage {
  mounted: string;
  clicked: string;
  unmounted: string;
  warnings: string[];
}

interface PageElement {
  innerHTML: string;
  click(): void;
}
interface PageWindow extends Record<string, unknown> {
  document: {
    body: PageElement;
    querySelector(selector: string): PageElement | null;
  };
}

const GLOBALS = [
  "document",
  "navigator",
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

/** Load the built entry in a DOM and use the page: click once, then unmount. */
export async function runVitePage(runtime: string, entry: string): Promise<VitePage> {
  const require = createRequire(path.join(runtime, "package.json"));
  const { Window } = require("happy-dom") as { Window: new () => PageWindow };
  const window = new Window();
  if (process.versions.bun)
    // Happy DOM under Bun leaves these Window intrinsics uninitialized.
    for (const key of ["Array", "String"] as const) window[key] ??= globalThis[key];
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
  window.document.body.innerHTML = '<div id="app"></div>';
  const page = window.document.querySelector("#app")!;
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => void warnings.push(args.map(String).join(" "));
  // Vue flushes a click's update in a microtask; a timer turn is after all of them.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  try {
    await import(pathToFileURL(entry).href);
    await settle();
    const mounted = page.innerHTML;
    const button = window.document.querySelector("#app button");
    assert.ok(button, `the built page must mount its button: ${mounted}`);
    button.click();
    await settle();
    const clicked = page.innerHTML;
    const unmount: unknown = Reflect.get(globalThis, "__v1Unmount");
    assert.equal(typeof unmount, "function");
    (unmount as () => void)();
    return { mounted, clicked, unmounted: page.innerHTML, warnings };
  } finally {
    console.warn = original;
    Reflect.deleteProperty(globalThis, "__v1Unmount");
  }
}

if (isEntrypoint(import.meta.url)) {
  const [runtime, entry, output] = process.argv.slice(2);
  assert.ok(runtime && entry && output);
  writeFileSync(output, JSON.stringify(await runVitePage(runtime, entry)), { flag: "wx" });
}
