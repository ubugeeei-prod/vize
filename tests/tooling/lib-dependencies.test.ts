import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parseAllDocuments } from "yaml";

import { sourceLibraryNames } from "../../tools/support/lib/packages.ts";

const root = new URL("../../", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root));

void test("modular libraries add only their importers, browser test tools, and build dependencies", () => {
  const record = JSON.parse(
    read("tests/_fixtures/tooling/modular-lib-dependencies/transition.json").toString(),
  );
  assert.equal(record.nativeAcceptanceCredit, false);
  for (const entry of record.files) {
    const before = read(entry.before.source);
    const after =
      entry.path === "pnpm-lock.yaml"
        ? read("tests/_fixtures/tooling/application-lib-dependencies/pnpm-lock.yaml.before.txt")
        : read(entry.path);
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
          .replace('  - "npm/compose/*"\n', '  - "npm/compose/*"\n  - "npm/lib/*"\n')
          .replace("  testing:\n", '  testing:\n    "@vitest/browser-playwright": 4.1.10\n')
          .replace(
            "    playwright: 1.65.0\n",
            "    playwright: 1.65.0\n    vitest: 4.1.10\n    vitest-browser-vue: 3.1.0\n",
          ),
      );
      continue;
    }
    if (entry.path === "tools/package.json") {
      const previous = JSON.parse(before.toString());
      const current = JSON.parse(after.toString());
      for (const dependency of ["@vue/compiler-sfc", "typescript", "vitest"]) {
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
    for (const dependency of ["@vue/compiler-sfc", "typescript", "vitest"]) {
      assert.ok(graph.importers.tools.devDependencies[dependency]);
      assert.equal(prior.importers.tools.devDependencies[dependency], undefined);
      delete graph.importers.tools.devDependencies[dependency];
    }
    for (const [name, version] of [
      ["@vitest/browser-playwright", "4.1.10"],
      ["vitest", "4.1.10"],
      ["vitest-browser-vue", "3.1.0"],
    ]) {
      assert.deepEqual(graph.catalogs.testing[name], { specifier: version, version });
      assert.equal(prior.catalogs.testing[name], undefined);
      delete graph.catalogs.testing[name];
    }
    for (const section of ["packages", "snapshots"]) {
      for (const prefix of ["@vitest/browser-playwright@4.1.10", "vitest-browser-vue@3.1.0"]) {
        const keys = Object.keys(graph[section]).filter(
          (name) => name === prefix || name.startsWith(`${prefix}(`),
        );
        assert.equal(keys.length, 1);
        assert.equal(prior[section][keys[0]!], undefined);
        delete graph[section][keys[0]!];
      }
    }
    assert.deepEqual(current, previous);
  }
});

void test("application libraries add only five source importers and preserve the complete frozen predecessor", () => {
  const record = JSON.parse(
    read("tests/_fixtures/tooling/application-lib-dependencies/transition.json").toString(),
  );
  assert.equal(record.schema, "vize.sourceLibraryImporters.v1");
  assert.equal(record.nativeAcceptanceCredit, false);
  assert.deepEqual(
    record.importers,
    sourceLibraryNames
      .filter((name) => name !== "button" && name !== "events")
      .map((name) => `npm/lib/${name}`),
  );
  const before = read(record.before.source);
  const after = read(record.after.path);
  for (const [bytes, binding] of [
    [before, record.before],
    [after, record.after],
  ] as const) {
    assert.equal(bytes.length, binding.bytes);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), binding.sha256);
  }
  const previous = parseAllDocuments(before.toString()).map((document) => document.toJS());
  const current = parseAllDocuments(after.toString()).map((document) => document.toJS());
  const graph = current.find((document) => document.importers?.tools);
  const prior = previous.find((document) => document.importers?.tools);
  let inverse = after.toString();
  for (const importer of record.importers) {
    assert.equal(prior.importers[importer], undefined);
    assert.deepEqual(graph.importers[importer], prior.importers["npm/lib/events"]);
    delete graph.importers[importer];
    const escaped = importer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const block = new RegExp(`\\n  ${escaped}:\\n[\\s\\S]*?(?=\\n  \\S|\\npackages:|$)`, "g");
    const matches = [...inverse.matchAll(block)];
    assert.equal(matches.length, 1, importer);
    inverse = inverse.replace(block, "");
  }
  assert.deepEqual(current, previous);
  assert.equal(inverse, before.toString());
});
