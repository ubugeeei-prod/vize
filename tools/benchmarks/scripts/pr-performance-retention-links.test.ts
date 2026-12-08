import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs, {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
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

function addOriginalProducerDependencies(f: ReturnType<typeof fixture>, withNamespace = true) {
  const driver = join(f.workspace, "driver");
  // This is a disposable synthetic provider, never installed or executed.
  write(join(driver, ".git/info/exclude"), "node_modules/\n");
  const vue = join(driver, "node_modules/.pnpm/vue@controlled/node_modules/vue");
  const namespace = join(dirname(vue), "@vue");
  writeJson(join(vue, "package.json"), { name: "vue", version: "3.0.0-controlled" });
  write(join(vue, "do-not-traverse.marker"), "dependency contents are outside the raw packet");
  if (withNamespace)
    write(
      join(namespace, "do-not-traverse.marker"),
      "namespace contents are outside the raw packet",
    );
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
      if (withNamespace) symlinkSync(namespace, join(full, "node_modules/@vue"), "dir");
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
    assert.equal(dirname(link.retained), join(f.custody, "link-metadata"));
    assert.equal(
      link.retained,
      join(
        f.custody,
        "link-metadata",
        createHash("sha256").update(link.original).digest("hex") + ".json",
      ),
    );
    assert.equal(existsSync(join(f.custody, "raw", relative(f.evidence, link.original))), false);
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

function producerLinks(root: string): string[] {
  const result: string[] = [];
  for (const name of readdirSync(root)) {
    const file = join(root, name),
      info = lstatSync(file);
    if (info.isSymbolicLink()) result.push(file);
    else if (info.isDirectory()) result.push(...producerLinks(file));
  }
  return result;
}

void test("link metadata cannot replace adjacent regular raw bytes and refuses an existing record", async (t) => {
  for (const existingMetadata of [false, true])
    await t.test(String(existingMetadata), (t) => {
      const f = fixture(t);
      const original = join(f.evidence, "measurements/raw/sample");
      const adjacent = original + ".symlink.json";
      symlinkSync(f.binary("head"), original);
      write(adjacent, "authored adjacent regular raw bytes\n");
      const metadata = join(
        f.custody,
        "link-metadata",
        createHash("sha256").update(original).digest("hex") + ".json",
      );
      if (existingMetadata) write(metadata, "exclusive existing metadata bytes\n");
      assert.throws(() => retainPrPerformanceEvidence("finish", f.env));
      const final = readJson(join(f.custody, "finish.json"));
      assert.equal(final.custodyVerified, false);
      assert.equal(
        readFileSync(join(f.custody, "raw/measurements/raw/sample.symlink.json"), "utf8"),
        "authored adjacent regular raw bytes\n",
      );
      const link = final.links.find((row: { original: string }) => row.original === original);
      assert(link);
      assert.equal(link.retained, metadata);
      assert.equal(link.traversed, false);
      if (existingMetadata) {
        assert.equal(readFileSync(metadata, "utf8"), "exclusive existing metadata bytes\n");
        assert.equal(link.sha256, null);
      } else assert.equal(readJson(metadata).target, f.binary("head"));
      for (const role of ["base", "head"])
        assert.deepEqual(readFileSync(join(f.custody, "elfs", role + "-vize.elf")), image);
    });
});

void test("completed control witnesses reject a missing link, all missing links, and removed project trees", async (t) => {
  for (const mutation of ["one", "all", "all-projects", "minimal-negative"] as const)
    await t.test(mutation, (t) => {
      const f = fixture(t);
      const provider = addOriginalProducerDependencies(f);
      const controls = join(f.evidence, "measurements/controls");
      const links = producerLinks(controls);
      assert.equal(links.length, 48);
      if (mutation === "one") rmSync(provider.first);
      else for (const link of links) rmSync(link);
      if (mutation === "all-projects") {
        rmSync(controls, { recursive: true });
        const report = readJson(f.reportPath);
        const completed = {
          qualified: true,
          baseline: {},
          witnesses: {
            script: true,
            templateProp: true,
            templateEvent: true,
            componentProp: true,
            fullCorpus: true,
          },
        };
        report.results = ["check", "check-max"].map((id) => ({
          id,
          correctness: { base: completed, head: completed },
        }));
        writeJson(f.reportPath, report);
      }
      if (mutation === "minimal-negative") {
        for (const lane of ["check", "check-max"])
          for (const role of ["base", "head"]) {
            const out = join(controls, lane, role);
            rmSync(join(out, "full-corpus"), { recursive: true });
            rmSync(join(out, "full-corpus-gate-plant"), { recursive: true });
          }
        writeJson(join(controls, "check/base/check-gate-plants/script/negative-sources.json"), {
          "App.vue": "controlled original invalid source",
        });
      }
      assert.throws(() => retainPrPerformanceEvidence("finish", f.env));
      const final = readJson(join(f.custody, "finish.json"));
      assert.equal(final.custodyVerified, false);
      assert.match(final.failures.join("\n"), /missing producer dependency link:/u);
      if (mutation !== "one") assert.equal(final.links.length, 0);
      for (const role of ["base", "head"])
        assert.deepEqual(readFileSync(join(f.custody, "elfs", role + "-vize.elf")), image);
      assert.equal(
        readFileSync(join(f.custody, "raw/measurements/raw/incomplete/stdout.txt"), "utf8"),
        "controlled partial raw\n",
      );
    });
});

void test("partial controls before plant creation retain baseline raw without requiring dependency links", async (t) => {
  for (const baseline of [null, { files: [], fileCount: 0, errorCount: 0, warningCount: 0 }])
    await t.test(baseline ? "baseline-complete" : "before-baseline", (t) => {
      const f = fixture(t);
      const report = readJson(f.reportPath);
      const partial = {
        qualified: false,
        reason: "controlled stop before plant creation",
        baseline,
        witnesses: {},
      };
      report.results = [{ id: "check", correctness: { base: partial, head: partial } }];
      writeJson(f.reportPath, report);
      writeJson(
        join(f.evidence, "measurements/controls/check/base/raw/baseline-full/invocation.json"),
        { status: 0 },
      );
      retainPrPerformanceEvidence("finish", f.env);
      const final = readJson(join(f.custody, "finish.json"));
      assert.equal(final.custodyVerified, true);
      assert.deepEqual(final.links, []);
      assert.deepEqual(final.failures, []);
      assert.equal(
        readJson(
          join(f.custody, "raw/measurements/controls/check/base/raw/baseline-full/invocation.json"),
        ).status,
        0,
      );
    });
});

void test("rejected evidence ancestors and report links are never read during metadata admission", async (t) => {
  for (const name of [
    "measurements",
    "build",
    "source-pair.json",
    "measurements/report.json",
  ] as const)
    await t.test(name, (t) => {
      const f = fixture(t);
      const rejected = join(f.evidence, name);
      const target = join(f.root, "foreign-target");
      if (name === "measurements" || name === "build") {
        mkdirSync(target);
        for (const file of ["report.json", "base.json", "head.json"])
          write(join(target, file), "LINKLEAK");
      } else write(target, "LINKLEAK");
      rmSync(rejected, { recursive: true });
      symlinkSync(target, rejected, name === "measurements" || name === "build" ? "dir" : "file");
      const originalRead = fs.readFileSync;
      let readsThroughRejectedPath = 0;
      fs.readFileSync = ((...args: Parameters<typeof fs.readFileSync>) => {
        const file = args[0];
        if (typeof file === "string" && (file === rejected || file.startsWith(rejected + "/"))) {
          readsThroughRejectedPath++;
          throw new Error("forbidden linked metadata read");
        }
        return originalRead(...args);
      }) as typeof fs.readFileSync;
      syncBuiltinESMExports();
      try {
        assert.throws(() => retainPrPerformanceEvidence("finish", f.env));
      } finally {
        fs.readFileSync = originalRead;
        syncBuiltinESMExports();
      }
      assert.equal(readsThroughRejectedPath, 0);
      const final = readJson(join(f.custody, "finish.json"));
      assert.equal(final.custodyVerified, false);
      assert.match(final.failures.join("\n"), /metadata admission refused for rejected raw links/u);
      assert(!readFileSync(join(f.custody, "finish.json"), "utf8").includes("LINKLEAK"));
      const link = final.links.find((row: { original: string }) => row.original === rejected);
      assert(link);
      assert.equal(readJson(link.retained).target, target);
      assert.equal(readJson(link.retained).traversed, false);
      assert(final.raw.length > 0);
      for (const role of ["base", "head"])
        assert.deepEqual(readFileSync(join(f.custody, "elfs", role + "-vize.elf")), image);
    });
});

void test("completed controls preserve the original producer's optional namespace rule", (t) => {
  const f = fixture(t);
  const provider = addOriginalProducerDependencies(f, false);
  assert.equal(existsSync(provider.namespace), false);
  retainPrPerformanceEvidence("finish", f.env);
  const final = readJson(join(f.custody, "finish.json"));
  assert.equal(final.custodyVerified, true);
  assert.deepEqual(final.failures, []);
  assert.equal(final.links.length, 24);
  assert(
    final.links.every(
      (link: { target: string; traversed: boolean }) =>
        link.target === provider.vue && link.traversed === false,
    ),
  );
});
