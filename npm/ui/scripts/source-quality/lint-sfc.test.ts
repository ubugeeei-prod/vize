import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { formatSfcLintResults, lintSfcFiles, sfcLintWorkerEnvironment } from "./lint-sfc.ts";

void test("discovers overlapping SFC roots once in deterministic order", async (context) => {
  const root = await mkdtemp(path.join(tmpdir(), "vize-ui-sfc-"));
  context.after(() => rm(root, { force: true, recursive: true }));
  await mkdir(path.join(root, "a"));
  await mkdir(path.join(root, "z"));
  await writeFile(path.join(root, "z", "Second.vue"), "<template><p>Second</p></template>");
  await writeFile(path.join(root, "a", "First.vue"), "<template><p>First</p></template>");

  const requestedFiles: string[] = [];
  const results = await lintSfcFiles(
    (_, options) => {
      requestedFiles.push(options.filename);
      assert.equal(options.preset, "opinionated");
      assert.equal(options.typeAware, true);
      assert.equal(options.helpLevel, "short");
      return { diagnostics: [] };
    },
    [root, root],
  );

  assert.deepEqual(
    requestedFiles.map((filename) => path.basename(filename)),
    ["First.vue", "Second.vue"],
  );
  assert.equal(results.length, 2);
});

void test("formats source locations and preserves warning severity", () => {
  const report = formatSfcLintResults([
    {
      filename: "src/Control.vue",
      diagnostics: [
        {
          rule: "a11y/control-name",
          severity: "warning",
          message: "Control requires an accessible name",
          location: { start: { line: 4, column: 7 } },
        },
      ],
    },
  ]);

  assert.equal(
    report,
    "src/Control.vue:4:7 warning a11y/control-name Control requires an accessible name",
  );
});

void test("eight lint shards divide Go execution capacity without changing other worker inputs", () => {
  const environment = { PATH: "/native/bin", CORSA_PATH: "/native/tsc" };
  const workers = Array.from({ length: 8 }, (_, index) =>
    sfcLintWorkerEnvironment(environment, index, 8, 16),
  );
  assert.deepEqual(
    workers.map((worker) => worker.GOMAXPROCS),
    Array(8).fill("2"),
  );
  assert.deepEqual(
    workers.map((worker) => worker.VIZE_UI_SFC_LINT_SHARD),
    Array.from({ length: 8 }, (_, index) => `${index}/8`),
  );
  for (const worker of workers) {
    assert.equal(worker.PATH, environment.PATH);
    assert.equal(worker.CORSA_PATH, environment.CORSA_PATH);
  }
  assert.deepEqual(environment, { PATH: "/native/bin", CORSA_PATH: "/native/tsc" });
});

void test("worker CPU budgets retain explicit Go tuning and stay positive on small machines", () => {
  assert.equal(sfcLintWorkerEnvironment({}, 0, 8, 1).GOMAXPROCS, "1");
  assert.equal(sfcLintWorkerEnvironment({}, 0, 1, 1).GOMAXPROCS, "1");
  assert.equal(sfcLintWorkerEnvironment({}, 0, 2, 16).GOMAXPROCS, "8");
  assert.equal(sfcLintWorkerEnvironment({}, 0, 8, 15).GOMAXPROCS, "1");
  assert.equal(sfcLintWorkerEnvironment({ GOMAXPROCS: "6" }, 0, 8, 16).GOMAXPROCS, "6");
  assert.equal(sfcLintWorkerEnvironment({ GOMAXPROCS: "" }, 0, 8, 16).GOMAXPROCS, "");
  assert.equal(sfcLintWorkerEnvironment({ GOMAXPROCS: "0" }, 0, 8, 16).GOMAXPROCS, "0");
});
