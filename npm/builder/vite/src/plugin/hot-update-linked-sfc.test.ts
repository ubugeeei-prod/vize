import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { DevEnvironment, EnvironmentModuleNode, HotUpdateOptions } from "vite";

import { compileFile } from "../compiler.ts";
import { makeState } from "../test/precompile-cache-project.ts";
import { toPluginVisibleVirtualId } from "../virtual.ts";
import { handleHotUpdateEnvironmentHook } from "./hot-update-environment.ts";

const good = "<template><p>{{ 1 }}</p></template>";
const refused = "<template><p>{{ 1 + }}</p></template>";

void test("a refused edit reaches the client when the watcher names the SFC by a link", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-linked-sfc-hmr-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const shared = path.join(fs.realpathSync(root), "shared");
  const linked = path.join(root, "app", "components");
  fs.mkdirSync(shared);
  fs.mkdirSync(path.dirname(linked));
  try {
    fs.symlinkSync(shared, linked, process.platform === "win32" ? "junction" : "dir");
  } catch {
    t.skip("directory symlinks are unavailable");
    return;
  }
  const physical = path.join(shared, "Card.vue");
  const watched = path.join(linked, "Card.vue");
  fs.writeFileSync(physical, good);

  const state = makeState(root);
  compileFile(physical, state.cache, { root, sourceMap: false, ssr: false, vapor: false }, good);
  const id = toPluginVisibleVirtualId(physical);
  const module = { id, url: id } as EnvironmentModuleNode;
  const environment = {
    name: "client",
    moduleGraph: {
      getModuleById: (wanted: string) => (wanted === id ? module : undefined),
      getModulesByFile() {},
      invalidateModule() {},
    },
    hot: { send() {} },
  } as unknown as DevEnvironment;
  const update = (file: string, source: string, modules: EnvironmentModuleNode[]) =>
    handleHotUpdateEnvironmentHook(state, environment, {
      type: "update",
      file,
      timestamp: 1,
      modules,
      read: async () => source,
      server: {} as HotUpdateOptions["server"],
    });

  assert.deepEqual(await update(watched, refused, []), [module]);
  assert.deepEqual(await update(watched, good, []), [module], "the repair reaches it too");
  assert.equal(
    await update(physical, refused, [module]),
    undefined,
    "Vite's default already names the module of the SFC's own path",
  );
});
