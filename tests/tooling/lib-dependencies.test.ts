import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parseAllDocuments } from "yaml";

const root = new URL("../../", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root));

void test("modular libraries add only their importers and build-tool dependencies", () => {
  const record = JSON.parse(
    read("tests/_fixtures/tooling/modular-lib-dependencies/transition.json").toString(),
  );
  assert.equal(record.nativeAcceptanceCredit, false);
  for (const entry of record.files) {
    const before = read(entry.before.source);
    const after = read(entry.path);
    for (const [bytes, binding] of [
      [before, entry.before],
      [after, entry.after],
    ] as const) {
      assert.equal(bytes.length, binding.bytes);
      assert.equal(createHash("sha256").update(bytes).digest("hex"), binding.sha256);
    }
    if (entry.path === "pnpm-workspace.yaml") {
      assert.equal(
        after.toString(),
        before
          .toString()
          .replace('  - "npm/compose/*"\n', '  - "npm/compose/*"\n  - "npm/lib/*"\n'),
      );
      continue;
    }
    if (entry.path === "tools/package.json") {
      const previous = JSON.parse(before.toString());
      const current = JSON.parse(after.toString());
      for (const dependency of ["@vue/compiler-sfc", "typescript"]) {
        assert.equal(previous.devDependencies[dependency], undefined);
        assert.ok(current.devDependencies[dependency]);
        delete current.devDependencies[dependency];
      }
      assert.deepEqual(current, previous);
      continue;
    }
    const previous = parseAllDocuments(before.toString()).map((document) => document.toJS());
    const current = parseAllDocuments(after.toString()).map((document) => document.toJS());
    const graph = current.find((document) => document.importers?.tools);
    const prior = previous.find((document) => document.importers?.tools);
    for (const name of ["npm/lib/button", "npm/lib/events"]) {
      assert.ok(graph.importers[name]);
      assert.equal(prior.importers[name], undefined);
      delete graph.importers[name];
    }
    for (const dependency of ["@vue/compiler-sfc", "typescript"]) {
      assert.ok(graph.importers.tools.devDependencies[dependency]);
      assert.equal(prior.importers.tools.devDependencies[dependency], undefined);
      delete graph.importers.tools.devDependencies[dependency];
    }
    assert.deepEqual(current, previous);
  }
});
