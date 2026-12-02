/**
 * One measured Vite dev server, run in a fresh process from the project
 * directory `vite-dev-project.mjs` wrote:
 *
 *   VITE_DEV_BENCH_VITE=<vite entry URL> node vite-dev-bench.mjs <components>
 *
 * Adapted from the dev-server reproduction (`dev-bench.mjs`) used to compare
 * `@vizejs/vite-plugin` with `@vitejs/plugin-vue`. It measures:
 *
 * - start: `createServer` and `listen`;
 * - first load: every module requested in the `client` environment, then in
 *   `ssr`;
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

const SETTLE_MS = 1500;
const WATCH_TIMEOUT_MS = 20_000;

const count = Number(process.argv[2]);
if (!Number.isInteger(count) || count <= 0) {
  throw new Error("vite-dev-bench: pass the component count");
}
const viteEntry = process.env.VITE_DEV_BENCH_VITE;
if (!viteEntry) throw new Error("vite-dev-bench: VITE_DEV_BENCH_VITE is not set");
const { createServer } = await import(viteEntry);

const elapsed = (start) => Number((performance.now() - start).toFixed(3));
const hotCalls = (globalThis.__viteDevBenchHotCalls ??= []);
const componentUrls = Array.from({ length: count }, (_, i) => `/src/components/Item${i}.vue`);

const startedAt = performance.now();
const server = await createServer({
  configFile: "vite.config.mjs",
  logLevel: "silent",
  server: { port: 0 },
});
await server.listen();
const startMs = elapsed(startedAt);
const { client, ssr } = server.environments;

const requestAll = async (environment, urls) => {
  const at = performance.now();
  const results = await Promise.all(urls.map((url) => environment.transformRequest(url)));
  return { ms: elapsed(at), results };
};
const firstClient = await requestAll(client, ["/src/main.ts", "/src/app.ts", ...componentUrls]);
const firstSsr = await requestAll(ssr, ["/src/entry-server.ts", "/src/app.ts", ...componentUrls]);
const firstLoad = { clientMs: firstClient.ms, ssrMs: firstSsr.ms };

// The watcher's change event, seen by a listener that runs before Vite's own.
const nextChange = () =>
  Promise.race([
    new Promise((resolve) => server.watcher.prependOnceListener("change", () => resolve(true))),
    sleep(WATCH_TIMEOUT_MS).then(() => false),
  ]);

const edit = async (file, change, urls, marker) => {
  const original = readFileSync(file, "utf8");
  const changed = nextChange();
  const hotFrom = hotCalls.length;
  writeFileSync(file, change(original));
  const sawChange = await changed;
  // The hot-update hooks start from Vite's own listener; let them finish.
  await sleep(SETTLE_MS);
  const hooks = hotCalls.slice(hotFrom);
  const clientRequests = await requestAll(client, urls);
  const ssrRequests = await requestAll(ssr, urls);
  const carrying = (results) => results.filter((result) => result?.code.includes(marker)).length;
  const result = {
    sawChange,
    hookCalls: hooks.length,
    hookMs: Number(hooks.reduce((sum, call) => sum + call.ms, 0).toFixed(3)),
    clientMs: clientRequests.ms,
    ssrMs: ssrRequests.ms,
    servedMs: Number((clientRequests.ms + ssrRequests.ms).toFixed(3)),
    outputs: urls.length,
    clientCarrying: carrying(clientRequests.results),
    ssrCarrying: carrying(ssrRequests.results),
  };
  const restored = nextChange();
  writeFileSync(file, original);
  result.sawRestore = await restored;
  await sleep(SETTLE_MS);
  return result;
};

const componentEdit = await edit(
  "src/components/Item0.vue",
  (source) => source.replace("{{ props.label }}", "{{ props.label }} edited"),
  [componentUrls[0]],
  "edited",
);
const typeEdit = await edit(
  "src/types.ts",
  (source) => source.replace("label: string;", "label: string;\n  extra?: string;"),
  componentUrls,
  "extra",
);

await server.close();
console.log(JSON.stringify({ startMs, firstLoad, componentEdit, typeEdit }));
