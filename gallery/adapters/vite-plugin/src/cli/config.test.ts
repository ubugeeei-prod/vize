import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { loadMuseaConfiguration, loadMuseaFileSet, loadMuseaVrtOptions } from "./config.ts";

void test("loads Musea VRT options from vite config plugin options", async () => {
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), "musea-vrt-config-"));
  const pluginOptionsUrl = pathToFileURL(path.resolve("src/plugin/options.ts")).href;
  const configPath = path.join(workspace, "vite.config.ts");

  await fs.promises.writeFile(
    configPath,
    `
      import { attachMuseaOptions } from ${JSON.stringify(pluginOptionsUrl)};

      export default {
        plugins: [
          attachMuseaOptions(
            { name: "vite-plugin-musea" },
            {
              vrt: {
                threshold: 0,
                viewports: [{ width: 320, height: 240, name: "tiny" }],
                capture: { settleTime: 250, waitForNetwork: false },
                comparison: { antiAliasing: false },
              },
            },
          ),
        ],
      };
    `,
  );

  assert.deepEqual(await loadMuseaVrtOptions(configPath, workspace), {
    threshold: 0,
    viewports: [{ width: 320, height: 240, name: "tiny" }],
    capture: { settleTime: 250, waitForNetwork: false },
    comparison: { antiAliasing: false },
  });
});

void test("ignores vite plugins without Musea VRT options", async () => {
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), "musea-vrt-config-"));
  const configPath = path.join(workspace, "vite.config.ts");

  await fs.promises.writeFile(
    configPath,
    `
      export default {
        plugins: [
          {
            name: "other-plugin",
            vrt: {
              threshold: 0,
            },
          },
        ],
      };
    `,
  );

  assert.equal(await loadMuseaVrtOptions(configPath, workspace), undefined);
});

void test("loads Musea include and exclude for the VRT file scan", async () => {
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), "musea-vrt-files-"));
  const pluginOptionsUrl = pathToFileURL(path.resolve("src/plugin/options.ts")).href;
  const configPath = path.join(workspace, "vite.config.ts");

  await fs.promises.writeFile(
    configPath,
    `
      import { attachMuseaOptions } from ${JSON.stringify(pluginOptionsUrl)};

      export default {
        root: "gallery",
        plugins: [
          attachMuseaOptions(
            { name: "vite-plugin-musea" },
            {
              include: ["../*/src/**/*.art.vue"],
              exclude: ["**/legacy/**"],
            },
          ),
        ],
      };
    `,
  );

  assert.deepEqual(await loadMuseaFileSet(configPath, workspace), {
    root: path.join(workspace, "gallery"),
    projectRoot: path.join(workspace, "gallery"),
    include: ["../*/src/**/*.art.vue"],
    exclude: ["**/legacy/**"],
  });
});

void test("missing vite config scans the working directory with the gallery defaults", async () => {
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), "musea-vrt-files-"));

  assert.deepEqual(await loadMuseaFileSet("vite.config.ts", workspace), {
    root: workspace,
    projectRoot: workspace,
    include: ["**/*.art.vue"],
    exclude: ["node_modules/**", "dist/**"],
  });
});

void test("missing vite config has no Musea VRT options", async () => {
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), "musea-vrt-config-"));

  assert.equal(await loadMuseaVrtOptions("vite.config.ts", workspace), undefined);
});

void test("a missing explicit Musea config never selects another authored config", async (t) => {
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), "musea-explicit-missing-"));
  t.after(() => fs.promises.rm(workspace, { force: true, recursive: true }));
  await fs.promises.writeFile(
    path.join(workspace, "vize.config.json"),
    JSON.stringify({ musea: { include: ["wrong/**/*.art.vue"], vrt: { threshold: 99 } } }),
  );
  await fs.promises.writeFile(
    path.join(workspace, "vite.config.mjs"),
    `throw new Error("an explicit missing config must not evaluate this config");`,
  );
  assert.deepEqual(await loadMuseaConfiguration("missing.config.mjs", workspace), {
    fileSet: {
      root: workspace,
      projectRoot: workspace,
      include: ["**/*.art.vue"],
      exclude: ["node_modules/**", "dist/**"],
    },
    vrt: undefined,
    configDir: workspace,
    previewBasePath: "/__musea__",
  });
});

void test("VRT and scanning use top-level vue.musea without a dedicated config", async (t) => {
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), "musea-vite-top-level-"));
  t.after(() => fs.promises.rm(workspace, { force: true, recursive: true }));
  await fs.promises.writeFile(
    path.join(workspace, "vite.config.mjs"),
    `export default {
      root: "gallery",
      vue: { musea: {
        include: ["../stories/**/*.art.vue"],
        exclude: ["**/legacy/**"],
        vrt: { threshold: 0, outDir: ".gallery-snapshots", viewports: [{ width: 320, height: 240 }] },
      } },
    };`,
  );

  assert.deepEqual(await loadMuseaFileSet("vite.config.mjs", workspace), {
    root: path.join(workspace, "gallery"),
    projectRoot: path.join(workspace, "gallery"),
    include: ["../stories/**/*.art.vue"],
    exclude: ["**/legacy/**"],
  });
  assert.deepEqual(await loadMuseaVrtOptions("vite.config.mjs", workspace), {
    threshold: 0,
    snapshotDir: ".gallery-snapshots",
    viewports: [{ width: 320, height: 240 }],
  });
  assert.equal(
    (await fs.promises.readdir(workspace)).some((name) => name.startsWith("vize.config.")),
    false,
  );
});

void test("Musea plugin options override individual shared options", async (t) => {
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), "musea-plugin-shared-"));
  t.after(() => fs.promises.rm(workspace, { force: true, recursive: true }));
  const pluginOptionsUrl = pathToFileURL(path.resolve("src/plugin/options.ts")).href;
  await fs.promises.writeFile(
    path.join(workspace, "vite.config.ts"),
    `import { attachMuseaOptions } from ${JSON.stringify(pluginOptionsUrl)};
    export default {
      vue: { musea: { exclude: ["**/legacy/**"], vrt: { threshold: 3, outDir: ".shared" } } },
      plugins: [attachMuseaOptions({ name: "vite-plugin-musea" }, {
        include: ["stories/**/*.art.vue"], vrt: { threshold: 0 },
      })],
    };`,
  );

  assert.deepEqual(await loadMuseaFileSet("vite.config.ts", workspace), {
    root: workspace,
    projectRoot: workspace,
    include: ["stories/**/*.art.vue"],
    exclude: ["**/legacy/**"],
  });
  assert.deepEqual(await loadMuseaVrtOptions("vite.config.ts", workspace), {
    threshold: 0,
    snapshotDir: ".shared",
  });
});

void test("retired dedicated JSON config cannot override canonical Vite Vue settings", async (t) => {
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), "musea-dedicated-priority-"));
  t.after(() => fs.promises.rm(workspace, { force: true, recursive: true }));
  await fs.promises.writeFile(
    path.join(workspace, "vite.config.mjs"),
    'export default { vue: { musea: { include: ["stories/**/*.art.vue"], vrt: { threshold: 0 } } } };',
  );
  await fs.promises.writeFile(
    path.join(workspace, "vize.config.json"),
    JSON.stringify({ musea: { include: ["wrong/**/*.art.vue"], vrt: { threshold: 9 } } }),
  );

  assert.deepEqual(await loadMuseaFileSet("vite.config.mjs", workspace), {
    root: workspace,
    projectRoot: workspace,
    include: ["stories/**/*.art.vue"],
    exclude: ["node_modules/**", "dist/**"],
  });
  assert.deepEqual(await loadMuseaVrtOptions("vite.config.mjs", workspace), { threshold: 0 });
});

void test("a custom Vite config is evaluated once and its vue settings are projected", async (t) => {
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), "musea-custom-vite-config-"));
  t.after(() => fs.promises.rm(workspace, { force: true, recursive: true }));
  const marker = path.join(workspace, "evaluated.txt");
  const configPath = path.join(workspace, "gallery.config.mjs");
  await fs.promises.writeFile(
    configPath,
    `
    import { appendFileSync } from "node:fs";
    appendFileSync(${JSON.stringify(marker)}, "evaluation\\n");
    export default ({ command }) => ({
      vue: { musea: { include: [command + "/**/*.art.vue"] } },
    });
  `,
  );

  assert.deepEqual(await loadMuseaConfiguration(configPath, workspace), {
    fileSet: {
      root: workspace,
      projectRoot: workspace,
      include: ["serve/**/*.art.vue"],
      exclude: ["node_modules/**", "dist/**"],
    },
    vrt: undefined,
    configDir: workspace,
    previewBasePath: "/__musea__",
  });
  assert.equal(await fs.promises.readFile(marker, "utf8"), "evaluation\n");
});

void test("automatic Vite config discovery supports mjs and its project root", async (t) => {
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), "musea-auto-vite-config-"));
  t.after(() => fs.promises.rm(workspace, { force: true, recursive: true }));
  await fs.promises.writeFile(
    path.join(workspace, "vite.config.mjs"),
    `
    export default { root: "gallery", vue: { musea: { include: ["stories/**/*.art.vue"] } } };
  `,
  );
  assert.deepEqual(await loadMuseaConfiguration(undefined, workspace), {
    fileSet: {
      root: path.join(workspace, "gallery"),
      projectRoot: path.join(workspace, "gallery"),
      include: ["stories/**/*.art.vue"],
      exclude: ["node_modules/**", "dist/**"],
    },
    vrt: undefined,
    configDir: workspace,
    previewBasePath: "/__musea__",
  });
});

void test("one configuration evaluation retains current project and preview metadata", async (t) => {
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), "musea-current-metadata-"));
  t.after(() => fs.promises.rm(workspace, { force: true, recursive: true }));
  const pluginOptionsUrl = pathToFileURL(path.resolve("src/plugin/options.ts")).href;
  const marker = path.join(workspace, "evaluated.txt");
  const configPath = path.join(workspace, "gallery.config.mjs");
  await fs.promises.writeFile(
    configPath,
    `import { appendFileSync } from "node:fs";
    import { attachMuseaOptions } from ${JSON.stringify(pluginOptionsUrl)};
    appendFileSync(${JSON.stringify(marker)}, "evaluation\\n");
    export default {
      root: "gallery", base: "/docs/",
      vue: { musea: { basePath: "/wrong", exclude: ["**/legacy/**"], vrt: { threshold: 9 } } },
      plugins: [attachMuseaOptions({ name: "vite-plugin-musea" }, {
        projectRoot: "..", basePath: "/stories", include: ["stories/**/*.art.vue"],
        vrt: { threshold: 0 },
      })],
    };`,
  );

  assert.deepEqual(await loadMuseaConfiguration(configPath, workspace), {
    fileSet: {
      root: path.join(workspace, "gallery"),
      projectRoot: workspace,
      include: ["stories/**/*.art.vue"],
      exclude: ["**/legacy/**"],
    },
    vrt: { threshold: 0 },
    configDir: workspace,
    previewBasePath: "/docs/stories",
  });
  assert.equal(await fs.promises.readFile(marker, "utf8"), "evaluation\n");
});

void test("Musea reads fluent Vue settings from one evaluation of the Vite config", async (t) => {
  const workspace = await fs.promises.mkdtemp(path.join(os.tmpdir(), "musea-fluent-vue-"));
  t.after(() => fs.promises.rm(workspace, { force: true, recursive: true }));
  const helperUrl = pathToFileURL(path.resolve("../../../builders/vite/src/vite-plus.ts")).href;
  const marker = path.join(workspace, "evaluated.txt");
  const configPath = path.join(workspace, "vite.config.mjs");
  await fs.promises.writeFile(
    configPath,
    `import { appendFileSync } from "node:fs";
    import { defineConfig } from ${JSON.stringify(helperUrl)};
    export default defineConfig(() => {
      appendFileSync(${JSON.stringify(marker)}, "evaluation\\n");
      return { root: "gallery" };
    }, { plugin: false, tasks: false, conflicts: false }).withVue({
      musea: { include: ["stories/**/*.art.vue"], basePath: "/stories", vrt: { threshold: 0 } },
    });`,
  );
  assert.deepEqual(await loadMuseaConfiguration(configPath, workspace), {
    fileSet: {
      root: path.join(workspace, "gallery"),
      projectRoot: path.join(workspace, "gallery"),
      include: ["stories/**/*.art.vue"],
      exclude: ["node_modules/**", "dist/**"],
    },
    vrt: { threshold: 0 },
    configDir: workspace,
    previewBasePath: "/stories",
  });
  assert.equal(await fs.promises.readFile(marker, "utf8"), "evaluation\n");
});
