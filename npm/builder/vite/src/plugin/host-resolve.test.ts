import assert from "node:assert/strict";
import { test } from "node:test";

import { makeState } from "../test/precompile-cache-project.ts";
import { resolvingOncePerCall } from "./host-resolve.ts";
import { resolveIdHook } from "./resolve.ts";

const ROOT = "/app";
const SFC = `${ROOT}/src/Item.vue?vue&vize`;
const OPTIMIZED_VUE = `${ROOT}/node_modules/.vite/deps/vue.js?v=1`;

function host() {
  const asked: string[] = [];
  const ctx = {
    environment: { name: "client" },
    async resolve(id: string, importer?: string) {
      asked.push(`${id} from ${importer}`);
      return id === "vue" ? { id: OPTIMIZED_VUE } : null;
    },
  };
  return { asked, ctx };
}

void test("a dev server asks the host once per question within one resolve", async () => {
  const state = makeState(ROOT);
  state.server = {} as never;
  const { asked, ctx } = host();
  for (let request = 1; request <= 3; request++) {
    const resolved = await resolveIdHook(ctx, state, "vue", SFC, {});
    assert.deepEqual(resolved, { id: OPTIMIZED_VUE });
    // Each request asks again: the answer can change between two of them.
    assert.deepEqual(asked, Array(request).fill(`vue from ${ROOT}/src/Item.vue`));
  }
});

void test("a build keeps asking once per build", async () => {
  const state = makeState(ROOT);
  const { asked, ctx } = host();
  for (let request = 0; request < 3; request++) {
    await resolveIdHook(ctx, state, "vue", SFC, {});
  }
  assert.equal(new Set(asked).size, asked.length, asked.join(", "));
});

void test("distinct questions are each asked, and failures reach every asker", async () => {
  let calls = 0;
  const ctx = resolvingOncePerCall({
    environment: { name: "client" },
    async resolve(id: string, importer?: string, options?: { skipSelf: boolean }) {
      calls++;
      if (id === "missing") throw new Error("not found");
      return { id: `${id}|${importer}|${options?.skipSelf}` };
    },
  });
  const first = ctx.resolve("a", "/x.ts", { skipSelf: true });
  assert.equal(ctx.resolve("a", "/x.ts", { skipSelf: true }), first);
  await ctx.resolve("a", "/y.ts", { skipSelf: true });
  await ctx.resolve("a", "/x.ts", { skipSelf: false });
  await ctx.resolve("a", "/x.ts");
  await ctx.resolve("b", "/x.ts", { skipSelf: true });
  assert.equal(calls, 5);
  await assert.rejects(ctx.resolve("missing"), /not found/);
  await assert.rejects(ctx.resolve("missing"), /not found/);
  assert.equal(calls, 6);
});
