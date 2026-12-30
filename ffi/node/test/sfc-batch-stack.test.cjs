const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");

// A worker stack overflow terminates the process before JS can catch it.
// Keep the two entry points isolated and compare the emitted modules.
function compile(mode) {
  const child = spawnSync(process.execPath, [__filename, mode], {
    encoding: "utf8",
    env: { ...process.env, RAYON_NUM_THREADS: "2", RUST_MIN_STACK: "1048576" },
  });
  assert.equal(
    child.status,
    0,
    `${mode} exited with ${child.signal ?? child.status}: ${child.stderr}`,
  );
  return JSON.parse(child.stdout);
}

const mode = process.argv[2];
if (mode === "single" || mode === "batch") {
  const native = require("../index.js");
  const depth = 5500;
  const nested = "[".repeat(depth) + "42" + "]".repeat(depth);
  const files = [
    {
      path: "Nested.vue",
      source: `<script setup>const result = ${nested}</script><template>{{ result }}</template>`,
    },
    { path: "Sibling.vue", source: "<template>ok</template>" },
  ];
  const rows =
    mode === "batch"
      ? native.compileSfcBatchWithResults(files).results
      : files.map(({ source, path }) => native.compileSfc(source, { filename: path }));
  for (const row of rows) assert.deepEqual(row.errors, []);
  assert.ok(rows[0].code.includes("42"));
  process.stdout.write(JSON.stringify(rows.map((row) => row.code)));
} else {
  void test("SFC batch workers have stack headroom through script finalization", () => {
    const single = compile("single");
    assert.deepEqual(compile("batch"), single);
  });
}
