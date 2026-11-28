import assert from "node:assert/strict";
import test from "node:test";
import { read } from "./custody.ts";

test("complete source custody can exceed Node's default synchronous capture limit", () => {
  const bytes = 2 * 1024 * 1024;
  const output = read(process.execPath, ["-e", `process.stdout.write('x'.repeat(${bytes}))`]);
  assert.equal(output.length, bytes);
  assert.equal(output, "x".repeat(bytes));
});

test("spawn failures and nonzero child statuses retain their actual failure", () => {
  assert.throws(() => read("/definitely/missing/unsafe-custody-command", []), /ENOENT/u);
  assert.throws(
    () =>
      read(process.execPath, [
        "-e",
        "process.stderr.write('source custody child failed');process.exit(17)",
      ]),
    /source custody child failed/u,
  );
});
