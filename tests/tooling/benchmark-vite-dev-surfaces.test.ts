import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  assertViteDevRun,
  buildViteDevSurfaces,
  VITE_DEV_STEPS,
} from "../../tools/benchmarks/scripts/compare-tools-vite-dev.ts";
import { viteDevTable } from "../../tools/benchmarks/scripts/published-snapshot-render.mjs";
import { writeViteDevProject } from "../../tools/benchmarks/scripts/vite-dev-project.ts";

function run(overrides: { start: number; edit: number; typeClient?: number }) {
  return {
    startMs: overrides.start,
    firstLoad: { clientMs: 900, ssrMs: 800, componentUrl: "/src/components/Item0.vue" },
    componentEdit: {
      sawChange: true,
      sawRestore: true,
      hookMs: 0.0004,
      servedMs: overrides.edit,
      outputs: 1,
      clientCarrying: 1,
      ssrCarrying: 1,
    },
    typeEdit: {
      sawChange: true,
      sawRestore: true,
      hookMs: 5,
      servedMs: 1000,
      outputs: 4,
      clientCarrying: overrides.typeClient ?? 4,
      ssrCarrying: 4,
    },
  };
}

test("every dev-server step is published with both sides, slower steps included", () => {
  const surfaces = buildViteDevSurfaces(
    {
      "vite-plugin-vue": [
        run({ start: 100, edit: 4, typeClient: 3 }),
        run({ start: 120, edit: 4 }),
      ],
      "vize-vite-plugin": [run({ start: 200, edit: 2 }), run({ start: 220, edit: 2 })],
    },
    4,
  );
  assert.deepEqual(
    surfaces.map((surface) => surface.id),
    VITE_DEV_STEPS.map((step) => step.id),
  );
  const start = surfaces[0]!;
  assert.deepEqual(
    start.variants.map((variant) => [variant.id, variant.medianMs]),
    [
      ["vite-plugin-vue", 110],
      ["vize-vite-plugin", 210],
    ],
  );
  assert.equal(start.primarySpeedup, 110 / 210);
  // Preserve sub-microsecond samples instead of inventing a minimum duration.
  const hook = surfaces.find((surface) => surface.id === "vite-dev-edit-hook")!;
  assert.ok(hook.variants.every((variant) => variant.runs.every((ms: number) => ms === 0.0004)));
  const typeEdit = surfaces.at(-1)!;
  assert.deepEqual(typeEdit.outputsCarryingEdit!["vite-plugin-vue"], {
    client: 3,
    ssr: 4,
    outputs: 4,
  });

  const rendered = viteDevTable({
    input: { viteDevComponentCount: 4, viteDevBarrelModules: 200 },
    surfaces,
  });
  assert.match(rendered, /\| Server start \| 110\.0ms \| 210\.0ms \| 1\.9× slower \|/u);
  assert.match(
    rendered,
    /\| Component edit served, client \+ ssr \| 4\.0ms \| 2\.0ms \| 2\.0× faster \|/u,
  );
  assert.match(rendered, /\| First load, client \| 900\.0ms \| 900\.0ms \| about even \|/u);
  assert.match(rendered, /@vitejs\/plugin-vue 3 \/ 4; @vizejs\/vite-plugin 4 \/ 4\./u);
});

test("plain SFC imports keep their URL, with the legacy ID accepted only for portable Vize", () => {
  const sample = run({ start: 1, edit: 1 });
  const plain = sample.firstLoad.componentUrl;
  assertViteDevRun(sample, "vize");
  assertViteDevRun(sample, "vize", "portable-vize");
  sample.firstLoad.componentUrl = `${plain}?vue&vize`;
  assert.throws(() => assertViteDevRun(sample, "vize"), /unexpected component URL/u);
  assertViteDevRun(sample, "vize", "portable-vize");
  for (const componentUrl of [
    undefined,
    "/src/components/Item1.vue",
    `${plain}?raw`,
    `${plain}?vue&vize-ssr`,
  ]) {
    const invalid = { ...sample, firstLoad: { ...sample.firstLoad, componentUrl } };
    assert.throws(
      () => assertViteDevRun(invalid, "vize", "portable-vize"),
      /unexpected component URL/u,
    );
  }
});

test("a run that misses an edit or serves a stale component fails the lane", () => {
  assert.doesNotThrow(() => assertViteDevRun(run({ start: 1, edit: 1 }), "vize"));
  const zeroHook = run({ start: 1, edit: 1 });
  zeroHook.componentEdit.hookMs = 0;
  assert.doesNotThrow(() => assertViteDevRun(zeroHook, "vize"));
  const unseen = run({ start: 1, edit: 1 });
  unseen.typeEdit.sawChange = false;
  assert.throws(() => assertViteDevRun(unseen, "vize"), /did not report the edit/u);
  const stale = run({ start: 1, edit: 1 });
  stale.componentEdit.ssrCarrying = 0;
  assert.throws(() => assertViteDevRun(stale, "vize"), /stale component/u);
  assert.throws(
    () => assertViteDevRun(run({ start: 1, edit: 1, typeClient: 0 }), "vue"),
    /stale shared type/u,
  );
});

test("both compilers get the same project apart from the plugin", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-vite-dev-project-"));
  try {
    const read = (dir: string) =>
      fs
        .readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name !== "vite.config.mjs")
        .map((entry) => {
          const file = path.join(entry.parentPath, entry.name);
          return [path.relative(dir, file), fs.readFileSync(file, "utf8")];
        })
        .sort((a, b) => a[0].localeCompare(b[0]));
    const vue = writeViteDevProject(path.join(root, "vue"), { compiler: "vue", components: 3 });
    const vize = writeViteDevProject(path.join(root, "vize"), {
      compiler: "vize",
      vizePluginUrl: "file:///vize/index.mjs",
      components: 3,
    });
    assert.deepEqual(read(vue.dir), read(vize.dir));
    assert.match(
      fs.readFileSync(path.join(vize.dir, "src", "models", "index.ts"), "utf8"),
      /Model199/u,
    );
    assert.match(
      fs.readFileSync(path.join(vize.dir, "vite.config.mjs"), "utf8"),
      /import vize from "file:\/\/\/vize\/index\.mjs"/u,
    );
    assert.throws(() => writeViteDevProject(path.join(root, "x"), { compiler: "vize" }), /URL/u);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
