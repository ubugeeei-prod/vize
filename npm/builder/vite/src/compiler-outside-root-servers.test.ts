/** Nuxt runs a client server and an SSR server around one plugin instance. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { createServer } from "vite";
import { vize } from "./plugin/index.ts";

const require = createRequire(import.meta.url);

void test("an outside-root edit reaches each server that serves the component", async (t) => {
  const workspace = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-two-servers-")));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const root = path.join(workspace, "app", "src");
  const component = path.join(workspace, "app", "library", "Page.vue");
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(path.dirname(component));
  fs.writeFileSync(component, "<template><h1>before</h1></template>");
  const plugins = vize({ configMode: false, isProduction: false });
  const start = () =>
    createServer({
      root,
      configFile: false,
      logLevel: "silent",
      plugins,
      resolve: { alias: [{ find: /^vue$/u, replacement: require.resolve("vue") }] },
      optimizeDeps: { noDiscovery: true, include: [] },
      server: { middlewareMode: true, ws: false, fs: { allow: [workspace] } },
    });
  const client = await start();
  t.after(() => client.close());
  // The last server is the one the shared plugin instance remembers.
  const ssr = await start();
  t.after(() => ssr.close());
  const url = `/@fs/${component.replaceAll("\\", "/").replace(/^\//u, "")}`;
  const environments = [client.environments.client, ssr.environments.ssr] as const;
  const code = async (index: 0 | 1) =>
    (await environments[index].transformRequest(url))?.code ?? "";
  for (const index of [0, 1] as const) assert.match(await code(index), /before/u);

  fs.writeFileSync(component, "<template><h1>after</h1></template>");
  for (const index of [0, 1] as const) {
    const deadline = Date.now() + 5_000;
    while (!/after/u.test(await code(index))) {
      assert(
        Date.now() < deadline,
        `the ${environments[index].name} server kept the old component`,
      );
      await pause(20);
    }
  }
});
