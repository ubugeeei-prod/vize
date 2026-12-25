import assert from "node:assert/strict";
import test from "node:test";

import {
  patchNuxtSsrStylesPlugin,
  toNuxtStyleRequestId,
  type NuxtSsrStylesVitePlugin,
} from "./ssr-styles-bridge.ts";

const VIZE_FILE = "vize-root-relative=&vize-file=%2Fapp%2Fpages%2Fstyle%2Evue";
const CSS_MODULE = `/app/pages/style.vue.__vize_style_1.module.css?vue=&type=style&index=1&lang=css&module=&${VIZE_FILE}`;
const SCSS_MODULE = `/app/pages/style.vue.__vize_style_0.module.scss?vue=&type=style&index=0&lang=scss&module=classes&${VIZE_FILE}`;
const SCOPED = `/app/pages/style.vue.__vize_style_0.css?vue=&type=style&index=0&scoped=data-v-1f2e3d4c&lang=css&${VIZE_FILE}`;
const PLUGIN_VUE_MODULE = "/app/pages/style.vue?vue&type=style&index=1&lang.module.css";

const EMPTY_STYLE_ID = "\0nuxt:ssr-styles:empty";
type Resolution = { id: string; moduleSideEffects?: boolean } | undefined;
type ResolveContext = {
  resolve(id: string, importer?: string, options?: object): Promise<{ id: string } | null>;
};
type ResolveId = (this: ResolveContext, id: string, importer?: string) => Promise<Resolution>;

/** Nuxt 4.7.1's `ssr-styles` plugin: one applied plugin per environment and its resolveId gate. */
function createNuxtSsrStylesPlugin(shape: "object" | "function" = "object") {
  const handler: ResolveId = async function (id, importer) {
    const environment = (this as unknown as { environment: { name: string } }).environment.name;
    if (
      environment === "ssr" &&
      /[?&]type=style/.test(id) &&
      !/[?&]inline(?:&|$)|\.module\.\w+$/.test(id)
    ) {
      return { id: EMPTY_STYLE_ID, moduleSideEffects: false };
    }
    const resolved = await this.resolve(id, importer, { skipSelf: true });
    return resolved ? { ...resolved, moduleSideEffects: false } : undefined;
  };
  const plugin = {
    name: "ssr-styles",
    applyToEnvironment(environment: { name: string }) {
      return {
        name: `nuxt:ssr-styles:${environment.name}`,
        resolveId: shape === "function" ? handler : { order: "pre", handler },
      };
    },
  };
  return plugin as NuxtSsrStylesVitePlugin & typeof plugin;
}

/** Resolve through the plugin an environment gets, recording what Vize's resolver is asked for. */
async function resolveIn(
  plugin: { applyToEnvironment(environment: { name: string }): unknown },
  environment: string,
  id: string,
): Promise<{ resolved: Resolution; requested: string[] }> {
  const applied = (await plugin.applyToEnvironment({ name: environment })) as {
    resolveId: ResolveId | { handler: ResolveId };
  };
  const hook = applied.resolveId;
  const requested: string[] = [];
  const context = {
    environment: { name: environment },
    async resolve(source: string) {
      requested.push(source);
      return { id: `/project${source}` };
    },
  };
  const resolved = await (typeof hook === "function" ? hook : hook.handler).call(
    context,
    id,
    "/app/pages/style.vue?vue&vize",
  );
  return { resolved, requested };
}

void test("Nuxt's style gate sees a Vize CSS Module request in plugin-vue's shape", () => {
  assert.equal(toNuxtStyleRequestId(CSS_MODULE), `${CSS_MODULE}&lang.module.css`);
  assert.equal(toNuxtStyleRequestId(SCSS_MODULE), `${SCSS_MODULE}&lang.module.scss`);
  assert.equal(toNuxtStyleRequestId(SCOPED), SCOPED);
  assert.equal(toNuxtStyleRequestId(PLUGIN_VUE_MODULE), PLUGIN_VUE_MODULE);
  // Nuxt's inline style entries already pass its gate.
  assert.equal(toNuxtStyleRequestId(`${CSS_MODULE}?inline&used`), `${CSS_MODULE}?inline&used`);
  assert.equal(toNuxtStyleRequestId(`${CSS_MODULE}&inline&used`), `${CSS_MODULE}&inline&used`);
});

void test("the server build keeps the class map of a Vize CSS Module", async () => {
  const stock = createNuxtSsrStylesPlugin();
  assert.deepEqual(await resolveIn(stock, "ssr", CSS_MODULE), {
    resolved: { id: EMPTY_STYLE_ID, moduleSideEffects: false },
    requested: [],
  });

  for (const shape of ["object", "function"] as const) {
    const plugin = createNuxtSsrStylesPlugin(shape);
    patchNuxtSsrStylesPlugin(plugin);
    patchNuxtSsrStylesPlugin(plugin);

    for (const id of [CSS_MODULE, SCSS_MODULE]) {
      assert.deepEqual(await resolveIn(plugin, "ssr", id), {
        resolved: { id: `/project${id}`, moduleSideEffects: false },
        requested: [id],
      });
      assert.deepEqual(await resolveIn(plugin, "client", id), {
        resolved: { id: `/project${id}`, moduleSideEffects: false },
        requested: [id],
      });
    }
  }
});

void test("styles without exports stay empty in the server build", async () => {
  const plugin = createNuxtSsrStylesPlugin();
  patchNuxtSsrStylesPlugin(plugin);

  assert.deepEqual(await resolveIn(plugin, "ssr", SCOPED), {
    resolved: { id: EMPTY_STYLE_ID, moduleSideEffects: false },
    requested: [],
  });
  assert.deepEqual(await resolveIn(plugin, "client", SCOPED), {
    resolved: { id: `/project${SCOPED}`, moduleSideEffects: false },
    requested: [SCOPED],
  });
  assert.deepEqual(await resolveIn(plugin, "ssr", `${CSS_MODULE}?inline&used`), {
    resolved: { id: `/project${CSS_MODULE}?inline&used`, moduleSideEffects: false },
    requested: [`${CSS_MODULE}?inline&used`],
  });
});

void test("applied plugins that arrive in a list or a promise are bridged", async () => {
  const single = createNuxtSsrStylesPlugin();
  const plugin = {
    name: "ssr-styles",
    applyToEnvironment: async (environment: { name: string }) => [
      single.applyToEnvironment(environment),
    ],
  };
  patchNuxtSsrStylesPlugin(plugin as NuxtSsrStylesVitePlugin);

  const [applied] = (await plugin.applyToEnvironment({ name: "ssr" })) as [object];
  assert.deepEqual(await resolveIn({ applyToEnvironment: () => applied }, "ssr", CSS_MODULE), {
    resolved: { id: `/project${CSS_MODULE}`, moduleSideEffects: false },
    requested: [CSS_MODULE],
  });
});

void test("other plugins and plugins without environments are left alone", () => {
  const other = { name: "nuxt:ssr-styles", applyToEnvironment: () => true };
  const apply = other.applyToEnvironment;
  patchNuxtSsrStylesPlugin(other);
  assert.equal(other.applyToEnvironment, apply);

  const withoutEnvironments: NuxtSsrStylesVitePlugin = { name: "ssr-styles" };
  patchNuxtSsrStylesPlugin(withoutEnvironments);
  patchNuxtSsrStylesPlugin(undefined);
  assert.deepEqual(withoutEnvironments, { name: "ssr-styles" });

  // `applyToEnvironment` may also answer with a plain boolean.
  const flag: NuxtSsrStylesVitePlugin = { name: "ssr-styles", applyToEnvironment: () => true };
  patchNuxtSsrStylesPlugin(flag);
  assert.equal(flag.applyToEnvironment?.({ name: "ssr" }), true);
});
