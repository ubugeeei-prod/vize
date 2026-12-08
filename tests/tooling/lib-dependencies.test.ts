import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parseAllDocuments } from "yaml";

import {
  beforeCrossSpawnSecurity,
  dependencyOwner,
  reverseCrossSpawnSecurityLeaves,
} from "./support/cross-spawn-security-history.ts";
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
    const after = beforeCrossSpawnSecurity(entry.path, dependencyOwner(entry.path));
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

void test("application libraries add source importers that match the modular library graph", () => {
  const graph = parseAllDocuments(read("pnpm-lock.yaml").toString())
    .map((document) => document.toJS())
    .find((document) => document.importers?.tools);
  const importers = sourceLibraryNames
    .filter((name) => name !== "button" && name !== "events")
    .map((name) => `npm/lib/${name}`);
  assert.deepEqual(importers, [
    "npm/lib/dialog",
    "npm/lib/fetch",
    "npm/lib/query",
    "npm/lib/state",
    "npm/lib/validation",
  ]);
  for (const importer of importers) {
    assert.deepEqual(graph.importers[importer], graph.importers["npm/lib/events"], importer);
  }
});

void test("cross-spawn security history binds complete owners and preserves unknown bytes", () => {
  const hash = (body: Buffer) => createHash("sha256").update(body).digest("hex");
  for (const file of ["pnpm-lock.yaml", "pnpm-workspace.yaml"]) {
    const current = dependencyOwner(file);
    const previous = beforeCrossSpawnSecurity(file, current);
    assert.notEqual(hash(current), hash(previous));
    assert.equal(beforeCrossSpawnSecurity(file, previous), previous);
    assert.equal(beforeCrossSpawnSecurity("foreign", current), current);
    const firstByteChanged = Buffer.from(current);
    firstByteChanged[0] = firstByteChanged[0]! ^ 1;
    for (const changed of [Buffer.concat([current, Buffer.from("\n")]), firstByteChanged]) {
      assert.equal(beforeCrossSpawnSecurity(file, changed), changed);
      assert.throws(() =>
        assert.equal(hash(beforeCrossSpawnSecurity(file, changed)), hash(previous)),
      );
    }
  }
});

void test("security leaf counts cannot normalize missing, duplicate or unrelated graph changes", () => {
  const file = "pnpm-lock.yaml";
  const current = dependencyOwner(file);
  const body = current.toString();
  for (const leaf of [
    "  cross-spawn@>=7.0.0 <7.1.1: 7.1.1\n",
    "  cross-spawn@7.1.1:\n",
    "      cross-spawn: 7.1.1\n",
    "sha512-5C1f5EJPk6MZcJQRmWrfv8T5Vo+9H/OIZTOJdrTAZlmQDeMdmZxMQD6IHJMkvmF253SajbDvJ8UHJy3xjj9tyA==",
  ]) {
    assert.ok(body.includes(leaf));
    assert.throws(() => reverseCrossSpawnSecurityLeaves(file, Buffer.from(body.replace(leaf, ""))));
    assert.throws(() =>
      reverseCrossSpawnSecurityLeaves(file, Buffer.from(body.replace(leaf, leaf + leaf))),
    );
  }
  const unrelated = Buffer.from(body.replace("lockfileVersion: '9.0'", "lockfileVersion: '8.0'"));
  assert.ok(!unrelated.equals(current));
  assert.ok(reverseCrossSpawnSecurityLeaves(file, unrelated));
  assert.equal(beforeCrossSpawnSecurity(file, unrelated), unrelated);
  assert.throws(() => reverseCrossSpawnSecurityLeaves("foreign", current));
  assert.throws(() => reverseCrossSpawnSecurityLeaves(file, Buffer.from([0xff])));
});
