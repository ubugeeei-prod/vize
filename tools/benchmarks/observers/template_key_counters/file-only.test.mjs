import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { hash } from "./contract.mjs";
import { recordedCommand } from "./commands.mjs";

test("file-only command results retain complete multi-chunk raw streams and native failure status", () => {
  const root = realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-counter-file-only-")));
  try {
    for (const status of [0, 7]) {
      const actual = recordedCommand(
        root,
        `file-only-${status}`,
        process.execPath,
        [
          "-e",
          `require('node:fs').writeSync(1,Buffer.alloc(2*1024*1024+5,97));require('node:fs').writeSync(2,'complete stderr');process.exit(${status})`,
        ],
        { cwd: root, env: {}, timeout: 5000, readOutput: false },
      );
      assert.equal(actual.stdout, undefined);
      assert.equal(actual.stderr, undefined);
      assert.equal(actual.row.status, status);
      assert.equal(actual.row.signal, null);
      assert.equal(actual.row.error, null);
      for (const stream of ["stdout", "stderr"]) {
        const bytes = readFileSync(path.join(root, actual.row[stream]));
        assert.equal(actual.row[`${stream}_bytes`], bytes.length);
        assert.equal(actual.row[`${stream}_sha256`], hash(bytes));
      }
      assert.equal(actual.row.stdout_bytes, 2 * 1024 * 1024 + 5);
      assert.equal(actual.row.stderr_bytes, 15);
    }
    const rows = readFileSync(path.join(root, "commands.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map(JSON.parse);
    assert.deepEqual(rows.map((row) => row.event), ["start", "end", "start", "end"]);
    assert.deepEqual(rows.filter((row) => row.event === "end").map((row) => row.status), [0, 7]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
