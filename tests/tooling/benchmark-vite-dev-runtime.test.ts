import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertViteDevRun } from "../../tools/benchmarks/scripts/compare-tools-vite-dev.ts";
import { writeViteDevProject } from "../../tools/benchmarks/scripts/vite-dev-project.ts";

test(
  "dev measurements reject a production-mode leak by checking real type HMR",
  { timeout: 60_000 },
  () => {
    const bench = new URL("../../tools/benchmarks/scripts/", import.meta.url);
    const require = createRequire(new URL("package.json", bench));
    const root = realpathSync(mkdtempSync(join(tmpdir(), "vize-dev-production-control-")));
    try {
      writeViteDevProject(root, { compiler: "vue", components: 8 });
      symlinkSync(
        fileURLToPath(new URL("node_modules", bench)),
        join(root, "node_modules"),
        process.platform === "win32" ? "junction" : "dir",
      );
      const child = spawnSync(
        process.execPath,
        [fileURLToPath(new URL("vite-dev-bench.ts", bench)), "8"],
        {
          cwd: root,
          encoding: "utf8",
          timeout: 55_000,
          env: {
            ...process.env,
            // Vite's build() leaves this value in the parent. Without the worker's
            // development override plugin-vue serves 0/8 updated type outputs.
            NODE_ENV: "production",
            VITE_DEV_BENCH_VITE: pathToFileURL(require.resolve("vite")).href,
            VITE_DEV_BENCH_TYPESCRIPT: createRequire(
              require.resolve("vue-tsc/package.json"),
            ).resolve("typescript"),
          },
        },
      );
      assert.equal(child.status, 0, child.stderr);
      const run = JSON.parse(child.stdout.trim().split("\n").at(-1) ?? "null");
      assertViteDevRun(run, "plugin-vue under a production parent");
      assert.equal(run.typeEdit.clientCarrying, 8);
      assert.equal(run.typeEdit.ssrCarrying, 8);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
