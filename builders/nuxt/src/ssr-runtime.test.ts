import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { dedupeVueRuntimePackages, externalizeVueRuntimeForNuxtSsr } from "./ssr-runtime.ts";

const RUNTIME = ["@vue/reactivity", "@vue/runtime-core", "@vue/runtime-dom", "@vue/shared"];

/** The dedupe list for a project whose `node_modules` holds these package directories. */
function dedupeFor(packages: readonly string[], links: Readonly<Record<string, string>> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-nuxt-dedupe-"));
  try {
    fs.writeFileSync(path.join(root, "package.json"), "{}");
    for (const name of packages) {
      const directory = path.join(root, "node_modules", name);
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(path.join(directory, "package.json"), "{}");
    }
    for (const [link, target] of Object.entries(links)) {
      const from = path.join(root, "node_modules", link);
      fs.mkdirSync(path.dirname(from), { recursive: true });
      fs.symlinkSync(path.join(root, "node_modules", target), from, "junction");
    }
    const vite: { resolve?: { dedupe?: string[] } } = { resolve: { dedupe: ["existing", "vue"] } };
    dedupeVueRuntimePackages(vite, root);
    return vite.resolve?.dedupe;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

void test("Vue's packages are deduped where the project resolves Vue's own copies", () => {
  assert.deepEqual(dedupeFor(["vue", ...RUNTIME]), ["existing", "vue", ...RUNTIME]);
});

void test("a project copy of @vue/shared that Vue does not use is not deduped", () => {
  assert.deepEqual(
    dedupeFor([
      "vue",
      ...RUNTIME,
      ...["reactivity", "runtime-core", "runtime-dom"].map(
        (name) => `@vue/${name}/node_modules/@vue/shared`,
      ),
      "vue/node_modules/@vue/shared",
    ]),
    ["existing", "vue", "@vue/reactivity", "@vue/runtime-core", "@vue/runtime-dom"],
  );
});

void test("packages that only Vue's runtime can resolve are not deduped", () => {
  const store = (name: string) => `.pnpm/${name.replace("/", "+")}/node_modules`;
  assert.deepEqual(
    dedupeFor(
      ["vue", ...RUNTIME].map((name) => `${store(name)}/${name}`),
      {
        vue: `${store("vue")}/vue`,
        [`${store("vue")}/@vue/runtime-dom`]: `${store("@vue/runtime-dom")}/@vue/runtime-dom`,
        [`${store("@vue/runtime-dom")}/@vue/shared`]: `${store("@vue/shared")}/@vue/shared`,
      },
    ),
    ["existing", "vue"],
  );
});

void test("a project without Vue adds only the package it names", () => {
  assert.deepEqual(dedupeFor(RUNTIME), ["existing", "vue"]);
});

void test("Nuxt SSR build shares external Vue with Vize SFC chunks", () => {
  const nitroRuntime = /^nitro\/runtime$/;
  const config = {
    build: { rolldownOptions: { external: [nitroRuntime, "#internal/nitro", "vue"] } },
  };

  externalizeVueRuntimeForNuxtSsr(config);
  externalizeVueRuntimeForNuxtSsr(config);

  assert.deepEqual(config.build.rolldownOptions.external, [
    nitroRuntime,
    "#internal/nitro",
    "vue",
    "vue/server-renderer",
    "@vue/server-renderer",
  ]);
});

void test("Nuxt SSR build preserves an external predicate", () => {
  const prior = (id: string) => id === "nitro/runtime";
  const config = { build: { rolldownOptions: { external: prior } } };
  externalizeVueRuntimeForNuxtSsr(config);

  assert.equal(config.build.rolldownOptions.external("vue"), true);
  assert.equal(config.build.rolldownOptions.external("vue/server-renderer"), true);
  assert.equal(config.build.rolldownOptions.external("@vue/server-renderer"), true);
  assert.equal(config.build.rolldownOptions.external("nitro/runtime"), true);
  assert.equal(config.build.rolldownOptions.external("other"), false);
});

void test("Vite builds without Rolldown options are left alone", () => {
  const config = { build: { rollupOptions: { external: ["nitro/runtime"] } } };
  externalizeVueRuntimeForNuxtSsr(config);
  assert.deepEqual(config, { build: { rollupOptions: { external: ["nitro/runtime"] } } });
});

void test("environment-scoped SSR externalization leaves the shared client build untouched", () => {
  const sharedBuild = { rolldownOptions: { external: ["existing"] } };
  const ssrBuild = { rolldownOptions: { external: ["server-only"] } };
  const config = { build: sharedBuild, environments: { ssr: { build: ssrBuild } } };
  const clientConfig = { build: sharedBuild, environments: { client: {} } };

  externalizeVueRuntimeForNuxtSsr(config);

  assert.deepEqual(clientConfig, {
    build: { rolldownOptions: { external: ["existing"] } },
    environments: { client: {} },
  });
  assert.deepEqual(config.environments.ssr.build.rolldownOptions.external, [
    "server-only",
    "vue",
    "vue/server-renderer",
    "@vue/server-renderer",
  ]);
});

void test("SSR environments retain an inherited predicate without changing shared options", () => {
  const calls: unknown[][] = [];
  const prior = (id: string, importer: string, resolved: boolean) => {
    calls.push([id, importer, resolved]);
    return id === "server-dependency";
  };
  const sharedOptions = { external: prior };
  const config = {
    build: { rolldownOptions: sharedOptions },
    environments: { ssr: { build: { rolldownOptions: sharedOptions } } },
  };

  externalizeVueRuntimeForNuxtSsr(config);

  assert.equal(config.build.rolldownOptions.external, prior);
  assert.equal(config.environments.ssr.build.rolldownOptions.external("vue", "entry", false), true);
  assert.equal(
    config.environments.ssr.build.rolldownOptions.external("server-dependency", "entry", true),
    true,
  );
  assert.deepEqual(calls, [["server-dependency", "entry", true]]);
});

void test("a client-only environment does not acquire server external rules", () => {
  const config = {
    build: { rolldownOptions: { external: ["existing"] } },
    environments: { client: {} },
  };
  externalizeVueRuntimeForNuxtSsr(config);
  assert.deepEqual(config, {
    build: { rolldownOptions: { external: ["existing"] } },
    environments: { client: {} },
  });
});

void test("SSR owns a shared build object before inheriting external rules", () => {
  const sharedBuild = { rolldownOptions: { external: ["existing"] } };
  const config = { build: sharedBuild, environments: { ssr: { build: sharedBuild } } };
  externalizeVueRuntimeForNuxtSsr(config);
  assert.notEqual(config.environments.ssr.build, sharedBuild);
  assert.notEqual(config.environments.ssr.build.rolldownOptions, sharedBuild.rolldownOptions);
  assert.deepEqual(sharedBuild.rolldownOptions.external, ["existing"]);
  assert.deepEqual(config.environments.ssr.build.rolldownOptions.external, [
    "existing",
    "vue",
    "vue/server-renderer",
    "@vue/server-renderer",
  ]);
});

void test("an empty SSR environment inherits root options without acquiring the root build", () => {
  const config: {
    build: { rolldownOptions: { external: string[] } };
    environments: { ssr: { build?: { rolldownOptions?: { external?: unknown } } } };
  } = { build: { rolldownOptions: { external: ["existing"] } }, environments: { ssr: {} } };
  externalizeVueRuntimeForNuxtSsr(config);
  assert.deepEqual(config.build.rolldownOptions.external, ["existing"]);
  assert.deepEqual(config.environments.ssr.build?.rolldownOptions?.external, [
    "existing",
    "vue",
    "vue/server-renderer",
    "@vue/server-renderer",
  ]);
});
