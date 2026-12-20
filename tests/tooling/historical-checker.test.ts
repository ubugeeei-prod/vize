import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { historicalChecker } from "./support/historical-checker.ts";

test("a historical capture cannot fall through to the workspace checker", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-original-checker-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const suffix = `${process.platform}-${process.arch}`;
  const name = `@typescript/typescript-${suffix}`;
  const workspace = path.join(root, "node_modules", name);
  const alias = path.join(root, "tests/node_modules", `historical-checker-${suffix}`);
  function stage(dir: string, version: string, pkg = name) {
    fs.mkdirSync(path.join(dir, "lib"), { recursive: true });
    fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: pkg, version }));
    fs.writeFileSync(
      path.join(dir, "lib", process.platform === "win32" ? "tsc.exe" : "tsc"),
      "fixture",
      { mode: 0o755 },
    );
  }
  stage(workspace, "7.0.2");
  assert.throws(() => historicalChecker(root), /ENOENT/);
  stage(alias, "7.1.2");
  assert.throws(() => historicalChecker(root), /historical checker version/);
  stage(alias, "7.0.2", "foreign");
  assert.throws(() => historicalChecker(root), /historical checker package/);
  stage(workspace, "7.1.2");
  stage(alias, "7.0.2");
  assert.equal(historicalChecker(root).directory, fs.realpathSync(alias));
});
