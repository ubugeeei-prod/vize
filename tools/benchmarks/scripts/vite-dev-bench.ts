/**
 * One measured Vite dev server, run in a fresh process from the project
 * directory `vite-dev-project.ts` wrote:
 *
 *   VITE_DEV_BENCH_VITE=<vite entry URL> node vite-dev-bench.ts <components>
 *
 * Adapted from the dev-server reproduction (`dev-bench.mjs`) used to compare
 * `@vizejs/vite-plugin` with `@vitejs/plugin-vue`. It measures:
 *
 * - start: `createServer` and `listen`;
 * - first load: in the `client` environment, then in `ssr`, the entry, then
 *   `app.ts`, then every component at the URL the transformed `app.ts`
 *   imports, as a browser or the SSR module runner requests it. Requesting a
 *   bare `/ItemN.vue` instead would compile a component under a URL no client
 *   asks for (vize serves `?vue&vize`), and compile it a second time once the
 *   real URL is requested;
 * - an edit to `Item0.vue` and an edit to `src/types.ts`, the props type every
 *   component shares: the compiler's hot-update hook time over all
 *   environments, then every affected module requested again in both
 *   environments, and how many of those outputs carry the edit.
 *
 * Times are unrounded milliseconds so a sub-millisecond request stays a
 * positive sample. Prints one JSON line on stdout.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";

import type { DevEdit } from "./benchmark-types.ts";
type Transformed = { code: string } | null;
interface Environment {
  name: string;
  transformRequest(url: string): Promise<Transformed>;
  moduleGraph: {
    getModuleByUrl(url: string): Promise<{ importedModules: Set<{ url: string }> } | undefined>;
  };
}
interface Server {
  listen(): Promise<void>;
  close(): Promise<void>;
  environments: { client: Environment; ssr: Environment };
  watcher: { prependOnceListener(event: string, listener: () => void): unknown };
}
type HotCall = { ms: number };
const globals = globalThis as typeof globalThis & { __viteDevBenchHotCalls?: HotCall[] };
const SETTLE_MS = 1500;
const WATCH_TIMEOUT_MS = 20_000;

const count = Number(process.argv[2]);
if (!Number.isInteger(count) || count <= 0) {
  throw new Error("vite-dev-bench: pass the component count");
}
const viteEntry = process.env.VITE_DEV_BENCH_VITE;
if (!viteEntry) throw new Error("vite-dev-bench: VITE_DEV_BENCH_VITE is not set");
// Vite build mutates the parent environment; these are development servers.
process.env.NODE_ENV = "development";
const { createServer } = await import(viteEntry);

const elapsed = (start: number) => performance.now() - start;
const hotCalls = (globals.__viteDevBenchHotCalls ??= []);

const startedAt = performance.now();
const server = (await createServer({
  configFile: "vite.config.mjs",
  logLevel: "silent",
  server: { port: 0 },
})) as Server;
await server.listen();
const startMs = elapsed(startedAt);
const { client, ssr } = server.environments;

const requestAll = async (environment: Environment, urls: string[]) => {
  const at = performance.now();
  const results = await Promise.all(urls.map((url) => environment.transformRequest(url)));
  if (results.some((result) => !result?.code)) {
    throw new Error(`vite-dev-bench: ${environment.name} served an empty module`);
  }
  return { ms: elapsed(at), results };
};

/** The component URLs the transformed `app.ts` imports, indexed by component. */
const importedComponentUrls = async (environment: Environment) => {
  const app = await environment.moduleGraph.getModuleByUrl("/src/app.ts");
  const urls = Array.from({ length: count }, () => "");
  for (const imported of app?.importedModules ?? []) {
    const index = /\/src\/components\/Item(\d+)\.vue(?:\?|$)/u.exec(imported.url)?.[1];
    if (index != null) urls[Number(index)] = imported.url;
  }
  if (urls.filter(Boolean).length !== count) {
    throw new Error(
      `vite-dev-bench: ${environment.name} app.ts imports no URL for some components`,
    );
  }
  return urls;
};

const firstLoadOf = async (environment: Environment, entry: string) => {
  const at = performance.now();
  await environment.transformRequest(entry);
  await environment.transformRequest("/src/app.ts");
  const urls = await importedComponentUrls(environment);
  await requestAll(environment, urls);
  return { ms: elapsed(at), urls };
};
const firstClient = await firstLoadOf(client, "/src/main.ts");
const firstSsr = await firstLoadOf(ssr, "/src/entry-server.ts");
const firstLoad = {
  clientMs: firstClient.ms,
  ssrMs: firstSsr.ms,
  componentUrl: firstClient.urls[0],
};

// The watcher's change event, seen by a listener that runs before Vite's own.
const nextChange = () =>
  Promise.race([
    new Promise<boolean>((resolve) =>
      server.watcher.prependOnceListener("change", () => resolve(true)),
    ),
    sleep(WATCH_TIMEOUT_MS, undefined, { ref: false }).then(() => false),
  ]);

const edit = async (
  file: string,
  change: (source: string) => string,
  pick: (urls: string[]) => string[],
  marker: string,
): Promise<DevEdit> => {
  const clientUrls = pick(firstClient.urls);
  const ssrUrls = pick(firstSsr.urls);
  const original = readFileSync(file, "utf8");
  const changed = nextChange();
  const hotFrom = hotCalls.length;
  writeFileSync(file, change(original));
  const sawChange = await changed;
  // The hot-update hooks start from Vite's own listener; let them finish.
  await sleep(SETTLE_MS);
  const hooks = hotCalls.slice(hotFrom);
  const clientRequests = await requestAll(client, clientUrls);
  const ssrRequests = await requestAll(ssr, ssrUrls);
  const carrying = (results: Transformed[]) =>
    results.filter((result) => result?.code.includes(marker)).length;
  const result: DevEdit = {
    sawChange,
    sawRestore: false,
    hookCalls: hooks.length,
    hookMs: hooks.reduce((sum, call) => sum + call.ms, 0),
    clientMs: clientRequests.ms,
    ssrMs: ssrRequests.ms,
    servedMs: clientRequests.ms + ssrRequests.ms,
    outputs: clientUrls.length,
    clientCarrying: carrying(clientRequests.results),
    ssrCarrying: carrying(ssrRequests.results),
  };
  const restored = nextChange();
  writeFileSync(file, original);
  result.sawRestore = await restored;
  await sleep(SETTLE_MS);
  for (const [environment, urls] of [
    [client, clientUrls],
    [ssr, ssrUrls],
  ] as const) {
    const restoredOutputs = await requestAll(environment, urls);
    if (carrying(restoredOutputs.results) !== 0) {
      throw new Error(`vite-dev-bench: ${environment.name} served a stale restored edit`);
    }
  }
  return result;
};

const componentEdit = await edit(
  "src/components/Item0.vue",
  (source) => source.replace("{{ props.label }}", "{{ props.label }} edited"),
  (urls) => [urls[0]],
  "edited",
);
const typeEdit = await edit(
  "src/types.ts",
  (source) => source.replace("label: string;", "label: string;\n  extra?: string;"),
  (urls) => urls,
  "extra",
);

await server.close();
console.log(JSON.stringify({ startMs, firstLoad, componentEdit, typeEdit }));
