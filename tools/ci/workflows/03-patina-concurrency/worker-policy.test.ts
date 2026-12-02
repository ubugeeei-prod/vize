import assert from "node:assert/strict";
import { test } from "node:test";
import { sfcLintWorkerEnvironment } from "../../../../npm/ui/scripts/source-quality/lint-sfc.ts";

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
