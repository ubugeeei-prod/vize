import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const observer = fileURLToPath(new URL("./script-binding-child-usage.py", import.meta.url));
const fixture = fileURLToPath(new URL("./script-binding-child-usage-fixture.py", import.meta.url));

void test("wait4 observer retains child output, failure status and original resource receipt", () => {
  const directory = mkdtempSync(join(tmpdir(), "vize-native-child-usage-"));
  try {
    const receipt = join(directory, "usage.json");
    const child = spawnSync(
      "python3",
      [observer, receipt, "--", "/usr/bin/python3", fixture, "1"],
      { encoding: "utf8" },
    );
    assert.equal(child.status, 1);
    assert.equal(child.stdout, "original");
    assert.equal(child.stderr, "");
    const bytes = readFileSync(receipt, "utf8");
    const row = JSON.parse(bytes);
    assert.equal(row.schema, "vize.native-child-resource-usage");
    assert.equal(row.exitCode, 1);
    assert.deepEqual(row.command, ["/usr/bin/python3", fixture, "1"]);
    assert.ok(row.childElapsedNs > 0);
    assert.ok(row.userSeconds + row.systemSeconds > 0);
    assert.ok(row.maxRssKiB > 0);
    const repeat = spawnSync(
      "python3",
      [observer, receipt, "--", "/usr/bin/python3", fixture, "0"],
      { encoding: "utf8" },
    );
    assert.notEqual(repeat.status, 0);
    assert.equal(readFileSync(receipt, "utf8"), bytes);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
