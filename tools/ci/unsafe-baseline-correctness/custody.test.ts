import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { read, assertPklVersion, recheckPkl } from "./custody.ts";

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

test("Pkl provider version is an exact release token", () => {
  assertPklVersion("Pkl 0.27.2 (Linux, Native)");
  for (const version of ["Pkl 0.27.20", "Pkl 0.27.2-alpha", "Pkl 0.27.2+build", "Pkl 0.30.2"])
    assert.throws(() => assertPklVersion(version));
});

test("provider recheck refusal is retained and permits later custody receipts", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "unsafe-provider-custody-"));
  const previous = process.env.VIZE_COVERAGE_CARGO;
  try {
    // Trigger the real guard before any provider or product command runs.
    process.env.VIZE_COVERAGE_CARGO = "forbidden-custody-control";
    assert.equal(recheckPkl(directory, [], directory), false);
    const failure = JSON.parse(
      fs.readFileSync(path.join(directory, "pkl-after-failure.json"), "utf8"),
    ) as { error: string };
    assert.match(failure.error, /original Cargo command/u);
    fs.writeFileSync(path.join(directory, "later-custody-receipt.json"), "{}\n");
    assert.ok(fs.existsSync(path.join(directory, "later-custody-receipt.json")));
  } finally {
    if (previous === undefined) delete process.env.VIZE_COVERAGE_CARGO;
    else process.env.VIZE_COVERAGE_CARGO = previous;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
