import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import type { HmrContext } from "vite";
import { compileFile } from "../compiler.ts";
import { makeState } from "../test/precompile-cache-project.ts";
import { toVirtualId } from "../virtual.ts";
import { handleHotUpdateHook } from "./hmr.ts";

const original = fs.readFileSync(
  new URL("../test/fixtures/issue-14326/App.vue.txt", import.meta.url),
  "utf8",
);

void test("#14326 undoing a template error updates the last good component", async () => {
  const file = "/src/App.vue";
  const state = makeState("/src");
  const good = original.replace("one", "two");
  let source = good;
  const compiled = compileFile(
    file,
    state.cache,
    { root: "/src", sourceMap: false, ssr: false, vapor: false },
    good,
  );
  state.ssrCache.set(file, compiled);
  const module = { url: toVirtualId(file) };
  const invalidated: unknown[] = [];
  const errors: unknown[] = [];
  const ctx = {
    file,
    server: {
      moduleGraph: {
        getModulesByFile: (id: string) => (id === module.url ? new Set([module]) : undefined),
        invalidateModule: (value: unknown) => invalidated.push(value),
      },
      ws: { send() {} },
    },
    read: async () => source,
  } as unknown as HmrContext;
  const options = { onRecompileError: (error: unknown) => errors.push(error) };
  assert.deepEqual(
    await handleHotUpdateHook(state, ctx, options),
    [],
    "a healthy identical save stays a no-op",
  );
  const served = state.cache.get(file);
  source = good.replace("</template>", "  <div>\n</template>");
  assert.equal(await handleHotUpdateHook(state, ctx, options), undefined);
  assert.equal(errors.length, 1);
  assert.match(String(errors[0]), /Element is missing end tag/);
  assert.equal(state.cache.get(file), served, "retain the last served client revision");
  source = good;
  assert.deepEqual(await handleHotUpdateHook(state, ctx, options), [module]);
  assert.deepEqual(invalidated, [module]);
  assert.equal(state.pendingHmrUpdateTypes.get(file), "template-only");
  assert.equal(state.cache.get(file)?.source, good);
  assert.equal(state.ssrCache.has(file), false, "an old SSR product cannot survive the error");
  assert.equal(errors.length, 1, "recovery emits no new diagnostic");
  assert.deepEqual(await handleHotUpdateHook(state, ctx, options), [], "recovery is consumed once");
  source = good.replace("</template>", "  <div>\n</template>");
  assert.equal(await handleHotUpdateHook(state, ctx, options), undefined);
  source = good.replace("two", "three");
  assert.deepEqual(await handleHotUpdateHook(state, ctx, options), [module]);
  assert.equal(state.pendingHmrUpdateTypes.get(file), "template-only");
  assert.equal(errors.length, 2, "both original compile failures remain visible");
  source = good.replace("</template>", "  <div>\n</template>");
  assert.equal(await handleHotUpdateHook(state, ctx, options), undefined);
  source = `${good}<style>p { color: red }</style>`;
  assert.deepEqual(await handleHotUpdateHook(state, ctx, options), [module]);
  assert.equal(state.pendingHmrUpdateTypes.get(file), "template-only");
  assert.equal(errors.length, 3, "a style repair still reports the original compile failure");
});
