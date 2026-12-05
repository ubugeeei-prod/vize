import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import test from "node:test";
import { prepareMinimalPlants, prepareCorpusPlant } from "./check-gate-plants.mjs";
import { retainPrPerformanceEvidence } from "./pr-performance-retention.ts";
import {
  digest,
  fixture,
  image,
  readJson,
  write,
  writeJson,
} from "./pr-performance-retention-fixture.ts";

function addOriginalProducerDependencies(f: ReturnType<typeof fixture>) {
  const driver = join(f.workspace, "driver");
  // This is a disposable synthetic provider, never installed or executed.
  write(join(driver, ".git/info/exclude"), "node_modules/\n");
  const vue = join(driver, "node_modules/.pnpm/vue@controlled/node_modules/vue");
  const namespace = join(dirname(vue), "@vue");
  writeJson(join(vue, "package.json"), { name: "vue", version: "3.0.0-controlled" });
  write(join(vue, "do-not-traverse.marker"), "dependency contents are outside the raw packet");
  write(join(namespace, "do-not-traverse.marker"), "namespace contents are outside the raw packet");
  symlinkSync(vue, join(driver, "node_modules/vue"), "dir");
  const report = readJson(f.reportPath);
  report.vue = {
    path: vue,
    packageJsonSha256: digest(join(vue, "package.json")),
    version: "3.0.0-controlled",
  };
  writeJson(f.reportPath, report);
  for (const lane of ["check", "check-max"])
    for (const role of ["base", "head"]) {
      const out = join(f.evidence, "measurements/controls", lane, role);
      // Exercise the owning original producers, including their verbatim clone.
      prepareMinimalPlants(out, vue);
      const full = join(out, "full-corpus");
      write(join(full, "App.vue"), "<template><div /></template>\n");
      writeJson(join(full, "tsconfig.json"), { include: ["App.vue"] });
      mkdirSync(join(full, "node_modules"));
      symlinkSync(vue, join(full, "node_modules/vue"), "dir");
      symlinkSync(namespace, join(full, "node_modules/@vue"), "dir");
      prepareCorpusPlant(full, { include: ["App.vue"] }, undefined);
    }
  return {
    vue,
    namespace,
    first: join(
      f.evidence,
      "measurements/controls/check/base/check-gate-plants/script/node_modules/vue",
    ),
  };
}

void test("original producer dependency links are recorded exactly without traversing either provider", (t) => {
  const f = fixture(t);
  const provider = addOriginalProducerDependencies(f);
  retainPrPerformanceEvidence("finish", f.env);
  const final = readJson(join(f.custody, "finish.json"));
  assert.equal(final.custodyVerified, true);
  assert.deepEqual(final.failures, []);
  assert.equal(final.links.length, 48);
  for (const link of final.links) {
    assert.equal(link.disposition, "producer-dependency");
    assert.equal(link.traversed, false);
    assert([provider.vue, provider.namespace].includes(link.target));
    assert.equal(readJson(link.retained).target, link.target);
    assert.equal(digest(link.retained), link.sha256);
    assert.equal(existsSync(link.retained.replace(/\.symlink\.json$/u, "")), false);
  }
  assert.equal(
    final.raw.some((row: { original: string }) => row.original.endsWith("do-not-traverse.marker")),
    false,
  );
  for (const role of ["base", "head"])
    assert.deepEqual(readFileSync(join(f.custody, "elfs", role + "-vize.elf")), image);
});

void test("foreign links and forged dependency authority retain raw and both images before rejection", async (t) => {
  for (const mutation of [
    "foreign-target",
    "foreign-namespace",
    "relative-target",
    "true-relative-target",
    "unknown-lane",
    "unknown-role",
    "unknown-project",
    "literal-backslash-path",
    "whole-node-modules",
    "reported-vue-path",
    "reported-vue-hash",
    "reported-vue-version",
    "provider-outside-driver",
    "missing-namespace",
    "missing-provider",
  ] as const) {
    await t.test(mutation, (t) => {
      const f = fixture(t);
      const provider = addOriginalProducerDependencies(f);
      if (
        mutation === "foreign-target" ||
        mutation === "relative-target" ||
        mutation === "true-relative-target"
      ) {
        rmSync(provider.first);
        symlinkSync(
          mutation === "foreign-target"
            ? f.binary("head")
            : mutation === "true-relative-target"
              ? relative(dirname(provider.first), provider.vue)
              : provider.vue + "/../vue",
          provider.first,
        );
      }
      if (mutation === "foreign-namespace") {
        const link = join(dirname(provider.first), "@vue");
        rmSync(link);
        symlinkSync(provider.vue, link, "dir");
      }
      const foreignProjects = {
        "unknown-lane": "check-extra/base/full-corpus",
        "unknown-role": "check/foreign/full-corpus",
        "unknown-project": "check/base/other-project",
        "literal-backslash-path": "check\\base\\full-corpus",
      };
      if (mutation in foreignProjects) {
        const link = join(
          f.evidence,
          "measurements/controls",
          foreignProjects[mutation as keyof typeof foreignProjects],
          "node_modules/vue",
        );
        mkdirSync(dirname(link), { recursive: true });
        symlinkSync(provider.vue, link, "dir");
      }
      if (mutation === "whole-node-modules") {
        const directory = dirname(provider.first);
        rmSync(directory, { recursive: true });
        symlinkSync(dirname(provider.vue), directory, "dir");
      }
      const report = readJson(f.reportPath);
      if (mutation === "reported-vue-path") report.vue.path = f.root;
      if (mutation === "reported-vue-hash") report.vue.packageJsonSha256 = "0".repeat(64);
      if (mutation === "reported-vue-version") report.vue.version = "9.9.9";
      if (mutation === "provider-outside-driver") {
        const foreign = join(f.root, "foreign-vue");
        writeJson(join(foreign, "package.json"), { name: "vue", version: "3.0.0-controlled" });
        const exposed = join(f.workspace, "driver/node_modules/vue");
        rmSync(exposed);
        symlinkSync(foreign, exposed, "dir");
        report.vue = {
          path: foreign,
          packageJsonSha256: digest(join(foreign, "package.json")),
          version: "3.0.0-controlled",
        };
      }
      if (mutation === "missing-namespace") rmSync(provider.namespace, { recursive: true });
      if (mutation === "missing-provider") rmSync(join(provider.vue, "package.json"));
      writeJson(f.reportPath, report);
      assert.throws(() => retainPrPerformanceEvidence("finish", f.env));
      const final = readJson(join(f.custody, "finish.json"));
      assert.equal(final.custodyVerified, false);
      assert(final.failures.length > 0);
      assert(final.links.length > 0);
      for (const link of final.links) {
        assert.equal(link.traversed, false);
        assert.equal(readJson(link.retained).target, link.target);
      }
      for (const role of ["base", "head"])
        assert.deepEqual(readFileSync(join(f.custody, "elfs", role + "-vize.elf")), image);
      assert.equal(
        readFileSync(join(f.custody, "raw/measurements/raw/incomplete/stdout.txt"), "utf8"),
        "controlled partial raw\n",
      );
    });
  }
});
