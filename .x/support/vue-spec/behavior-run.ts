import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { finish, pass, settle, startClock, stopClock } from "./behavior-clock.ts";
import type { RELEASES } from "./releases.ts";

/** What runs a component: Vapor, the virtual DOM, or the server. */
export type Target = "vapor" | "vdom" | "ssr";

export interface BehaviorCase {
  readonly id: string;
  readonly name: string;
  readonly input: string;
  readonly files?: Readonly<Record<string, string>>;
  readonly steps?: readonly string[];
  /** Where Vue can run it, when that is not everywhere. */
  readonly targets?: readonly Target[];
}

/** What there is to see at the start, or after a step. */
export interface Moment {
  readonly html: string;
  readonly log: readonly string[];
  readonly warnings: readonly string[];
}

const VOID = new Set(["br", "hr", "img", "input", "link", "meta", "source", "wbr"]);

const escapeText = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * The DOM below `node` as HTML. Comments and empty texts are how a renderer finds
 * its way, and the order of attributes has no meaning, so none of them show. A form
 * control shows its live state.
 */
function toHtml(node: any): string {
  return [...node.childNodes]
    .map((child: any) => {
      if (child.nodeType === 3) return escapeText(child.data);
      if (child.nodeType !== 1) return "";
      const tag = child.localName as string;
      const attributes = new Map<string, string>(
        [...child.attributes].map(({ name, value }: any) => [name, value]),
      );
      attributes.delete("style");
      if (child.style?.cssText) attributes.set("style", child.style.cssText);
      const live = (name: string, on: boolean) =>
        on ? attributes.set(name, "") : attributes.delete(name);
      if (tag === "option") live("selected", child.selected);
      else if (tag === "input" && /^(?:checkbox|radio)$/u.test(child.type)) {
        live("checked", child.checked);
      } else if (tag === "input" || tag === "textarea" || tag === "select") {
        attributes.delete("value");
        if (tag !== "select" && child.value !== "") attributes.set("value", child.value);
      }
      const written = [...attributes]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([name, value]) => (value === "" ? ` ${name}` : ` ${name}="${escapeText(value)}"`))
        .join("");
      const content = tag === "textarea" ? "" : toHtml(child);
      return VOID.has(tag) ? `<${tag}${written}>` : `<${tag}${written}>${content}</${tag}>`;
    })
    .join("");
}

/** Puts a DOM on the global scope, where the browser builds of Vue look for it. */
export function installDom(root: string): any {
  const fromTests = createRequire(path.join(root, "tests/package.json"));
  const { Window } = fromTests("happy-dom");
  const window = new Window({ url: "https://example.com/" });
  for (const name of Object.getOwnPropertyNames(window)) {
    if (/^(?:document|\w*Document|Node|Text|Comment|\w*Element|\w*Event|ShadowRoot)$/u.test(name)) {
      (globalThis as any)[name] = window[name];
    }
  }
  // Vue asks `document instanceof Document`, which is not true in happy-dom.
  (globalThis as any).Document = window.HTMLDocument;
  (globalThis as any).window = globalThis;
  return window;
}

const firstLine = (message: string): string => message.split("\n")[0]!.trim();

/** Does one step, such as `click button` or `type input = Evan`. */
function act(container: any, step: string): void {
  const [, action, selector, value = ""] = /^(\w+) (.+?)(?: = (.*))?$/u.exec(step) ?? [];
  const element = selector && container.querySelector(selector);
  if (!element) throw new Error(`Nothing to act on: ${step}`);
  const fire = (type: string, Kind: typeof Event | typeof KeyboardEvent = Event, init = {}) =>
    element.dispatchEvent(new Kind(type, { bubbles: true, cancelable: true, ...init }));
  if (action === "click") element.click();
  else if (action === "press") {
    fire("keydown", KeyboardEvent, { key: value });
    fire("keyup", KeyboardEvent, { key: value });
  } else if (action === "type" || action === "change") {
    element.focus();
    element.value = value;
    fire(action === "type" ? "input" : "change");
    if (action === "change") element.blur();
  } else if (action === "select") {
    for (const option of element.options) option.selected = option.value === value;
    fire("change");
  } else throw new Error(`Unknown step: ${step}`);
}

export async function loadRuntime(root: string, release: (typeof RELEASES)[number]) {
  const fromHost = createRequire(path.join(root, release.from));
  const directory = path.dirname(fs.realpathSync(fromHost.resolve(`${release.name}/package.json`)));
  const fromVue = createRequire(path.join(directory, "package.json"));
  const sfc = fromVue("@vue/compiler-sfc");
  const browser = path.join(
    directory,
    `dist/vue.runtime${release.vapor ? "-with-vapor" : ""}.esm-browser.js`,
  );
  const server = path.join(directory, "index.mjs");
  const { info } = console;
  console.info = () => {};
  const vue = await import(pathToFileURL(browser).href);
  console.info = info;
  const { renderToString } = fromVue("@vue/server-renderer");
  const serverVue = fromVue("./index.js");

  /** The compiled module of one `.vue` file, or nothing when Vapor cannot have it. */
  const compile = (target: Target, id: string, source: string): string | undefined => {
    // A template on its own gets a script, because only a script is a whole module.
    const whole = /^<script/mu.test(source) ? source : `<script setup>\n;\n</script>\n${source}`;
    const { descriptor, errors } = sfc.parse(whole, { filename: `${id}.vue`, sourceMap: false });
    if (errors.length > 0) throw errors[0];
    if (target === "vapor" && !descriptor.scriptSetup) return undefined;
    const { content } = sfc.compileScript(descriptor, {
      id,
      inlineTemplate: true,
      vapor: target === "vapor",
      templateOptions: { ssr: target === "ssr", ssrCssVars: descriptor.cssVars },
    });
    return content
      .replace(
        /(from\s*)["']vue["']/gu,
        `$1"${pathToFileURL(target === "ssr" ? server : browser).href}"`,
      )
      .replace(
        /(from\s*)["']vue\/server-renderer["']/gu,
        `$1"${pathToFileURL(fromVue.resolve("@vue/server-renderer")).href}"`,
      )
      .replace(/(from\s*|import\()["']\.\/(\w+)\.vue["']/gu, `$1"./$2.mjs"`);
  };

  return {
    version: fromVue("./package.json").version as string,
    /** What the component shows at the start and after each step. */
    async run(
      target: Target,
      item: BehaviorCase,
      directory: string,
    ): Promise<Moment[] | undefined> {
      let log: string[] = [];
      let warnings: string[] = [];
      const { log: print, warn, info } = console;
      startClock();
      console.info = () => {};
      console.log = (...values) => void log.push(values.map(String).join(" "));
      console.warn = (message) =>
        void warnings.push(firstLine(String(message).replace(/^\[Vue warn\]:? /u, "")));
      // Vue gives up on an endless update by rejecting a promise that nobody has.
      const reject = (error: unknown) =>
        void warnings.push(firstLine(error instanceof Error ? error.message : String(error)));
      process.on("unhandledRejection", reject);
      try {
        const home = path.join(directory, target, item.id);
        fs.mkdirSync(home, { recursive: true });
        for (const [name, source] of Object.entries({ "App.vue": item.input, ...item.files })) {
          const code = compile(target, path.basename(name, ".vue"), source);
          if (code === undefined) return undefined;
          fs.writeFileSync(path.join(home, name.replace(/\.vue$/u, ".mjs")), code);
        }
        // The compiler warns about what Vapor leaves out. This is about what Vue does.
        warnings = [];
        const { default: App } = await import(pathToFileURL(path.join(home, "App.mjs")).href);
        const container = document.createElement("div");
        document.body.append(container);
        const moments: Moment[] = [];
        const look = async () => {
          await settle();
          moments.push({ html: toHtml(container), log, warnings });
          log = [];
          warnings = [];
        };
        if (target === "ssr") {
          container.innerHTML = await finish(renderToString(serverVue.createSSRApp(App)));
          await look();
          container.remove();
          return moments;
        }
        const app = target === "vapor" ? vue.createVaporApp(App) : vue.createApp(App);
        app.config.errorHandler = (error: Error | string) =>
          void warnings.push(firstLine(typeof error === "string" ? error : error.message));
        app.mount(container);
        await look();
        for (const step of item.steps ?? []) {
          if (step === "unmount") app.unmount();
          else if (step.startsWith("wait ")) await pass(Number(step.slice("wait ".length)));
          else act(container, step);
          await look();
        }
        if (!item.steps?.includes("unmount")) app.unmount();
        container.remove();
        return moments;
      } finally {
        console.log = print;
        console.warn = warn;
        console.info = info;
        stopClock();
        process.off("unhandledRejection", reject);
      }
    },
  };
}
