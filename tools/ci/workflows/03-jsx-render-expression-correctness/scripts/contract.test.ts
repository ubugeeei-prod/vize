import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Commands } from "./commands.ts";
import { listedTests, read, rustResults, type RustCase } from "./contract.ts";

const spec: RustCase = {
  id: "focused",
  package: "vize_l2",
  selector: ["--test", "render_expr"],
  exact: 1,
  required: ["real_case"],
};
const successful =
  "test real_case ... ok\n\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\n";
test("case census requires every selected name and refuses zero, filtered, truncated or new ignored results", () => {
  assert.deepEqual(listedTests("real_case: test\n\n1 test, 0 benchmarks\n"), ["real_case"]);
  assert.deepEqual(rustResults(successful, ["real_case"], spec, process.cwd()), [
    { name: "real_case", outcome: "ok", reason: null },
  ]);
  for (const text of [
    "",
    successful.replace("0 filtered out", "1 filtered out"),
    successful.replace("test real_case ... ok\n", ""),
    successful.replace("test real_case ... ok", "test other ... ok"),
    successful
      .replace("test real_case ... ok", "test real_case ... ignored, new reason")
      .replace("1 passed; 0 failed; 0 ignored", "0 passed; 0 failed; 1 ignored"),
  ])
    assert.throws(() => rustResults(text, ["real_case"], spec, process.cwd()));
  assert.throws(() => listedTests("0 tests, 0 benchmarks\n"));
});
test("failed commands retain exact argv, both raw streams and nonzero outcome without retry", async () => {
  const evidence = fs.mkdtempSync(path.join(os.tmpdir(), "jsx-correctness-command-"));
  try {
    const runner = new Commands(evidence, process.env);
    const argv = [
      process.execPath,
      "-e",
      "process.stdout.write('actual stdout');process.stderr.write('actual stderr');process.exitCode=3",
    ];
    const row = await runner.run("constructed-failure", argv, process.cwd());
    assert.equal(row.status, 3);
    assert.equal(row.error, null);
    assert.equal(row.signal, null);
    assert.equal(fs.readFileSync(row.stdout, "utf8"), "actual stdout");
    assert.equal(fs.readFileSync(row.stderr, "utf8"), "actual stderr");
    assert.deepEqual(read(path.join(evidence, "commands.json")), [{ ...row, argv }]);
    assert.equal(runner.rows.length, 1);
  } finally {
    fs.rmSync(evidence, { recursive: true, force: true });
  }
});
