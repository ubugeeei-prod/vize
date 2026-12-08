import assert from "node:assert/strict";
import test from "node:test";

import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";

import { atom, derivedAtom } from "../../npm/lib/state/src/atom.ts";
import { createStore } from "../../npm/lib/state/src/create-store.ts";
import { useAtomValue } from "../../npm/lib/state/src/use-atom.ts";
import { defineQuery } from "../../npm/lib/query/src/define-query.ts";
import { createQueryClient } from "../../npm/lib/query/src/create-query-client.ts";
import { useQuery } from "../../npm/lib/query/src/use-query.ts";

void test("server requests share definitions while keeping atom values and query snapshots isolated", async () => {
  const count = atom(0);
  const doubled = derivedAtom((get) => get(count) * 2);

  async function render(user: string, initial: number) {
    const store = createStore();
    const client = createQueryClient();
    store.set(count, initial);
    const query = defineQuery({ key: ["user", user], load: async () => user, staleTime: Infinity });
    try {
      await client.fetch(query);
      const app = createSSRApp({
        setup() {
          const value = useAtomValue(store, doubled);
          const result = useQuery(client, query);
          return () => h("p", `${result.data.value}:${value.value}`);
        },
      });
      return { html: await renderToString(app), snapshot: client.dehydrate() };
    } finally {
      client.dispose();
    }
  }

  const [first, second] = await Promise.all([render("Ada", 2), render("Grace", 7)]);
  assert.equal(first.html, "<p>Ada:4</p>");
  assert.equal(second.html, "<p>Grace:14</p>");
  assert.equal(JSON.stringify(first.snapshot).includes("Grace"), false);
  assert.equal(JSON.stringify(second.snapshot).includes("Ada"), false);
  const restored = createQueryClient();
  restored.hydrate(JSON.parse(JSON.stringify(first.snapshot)));
  const query = defineQuery({
    key: ["user", "Ada"],
    load: async () => {
      throw new Error("hydrated data should be fresh");
    },
    staleTime: Infinity,
  });
  assert.equal(await restored.fetch(query), "Ada");
  restored.dispose();
});
