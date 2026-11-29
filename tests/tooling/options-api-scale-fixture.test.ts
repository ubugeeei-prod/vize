import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { posix } from "node:path";
import test from "node:test";
import { generateOptionsApiScaleFixture } from "../../tools/benchmarks/scripts/options-api-scale-fixture.ts";

test("every input byte of the recorded constructor experiment remains reproducible", () => {
  const receipt = JSON.parse(
    readFileSync(
      new URL("../_fixtures/tooling/constructor-export-measurement.json", import.meta.url),
      "utf8",
    ),
  );
  const fixture = generateOptionsApiScaleFixture(receipt.fixture.options);
  const hashes = Object.fromEntries(
    [...fixture.files].map(([file, source]) => [
      file,
      createHash("sha256").update(source).digest("hex"),
    ]),
  );
  assert.deepEqual(hashes, receipt.fixture.allAuthoredFixtureHashes);
});

test("Options API stress inputs are deterministic and cover every requested component and project", () => {
  const options = { sfcs: 1473, features: 60, rows: 4 };
  const first = generateOptionsApiScaleFixture(options);
  assert.deepEqual(first, generateOptionsApiScaleFixture(options));
  assert.equal([...first.files.keys()].filter((path) => path.endsWith(".vue")).length, 1473);
  assert.equal(first.projects, 62);
  assert.equal(first.optionsCount + first.setupCount, 1473);
  assert.ok(first.optionsCount / 1473 > 0.87);
  assert.equal(first.plants.length, 0);
  const root = JSON.parse(first.files.get("tsconfig.json")!);
  const seen = new Set<string>();
  for (const { path } of root.references) {
    const directory = posix.normalize(path);
    const config = JSON.parse(first.files.get(`${directory}/tsconfig.json`)!);
    for (const dependency of config.references)
      assert.ok(seen.has(posix.normalize(posix.join(directory, dependency.path))));
    seen.add(directory);
  }
  assert.equal(seen.size, 62);
  const base = JSON.parse(first.files.get("tsconfig.base.json")!);
  assert.equal(base.compilerOptions.strict, true);
  assert.equal(base.compilerOptions.skipLibCheck, false);
  assert.equal(base.vueCompilerOptions.strictTemplates, true);
});

test("negative controls preserve all positive files except their exact script, prop and member plants", () => {
  const positive = generateOptionsApiScaleFixture({ sfcs: 50, features: 4, rows: 2 });
  const negative = generateOptionsApiScaleFixture({
    sfcs: 50,
    features: 4,
    rows: 2,
    negative: true,
  });
  assert.equal(negative.plants.length, 9);
  assert.equal(new Set(negative.plants.map(({ file }) => file)).size, 3);
  const changed = new Set(negative.plants.map(({ file }) => file));
  assert.deepEqual([...positive.files.keys()], [...negative.files.keys()]);
  for (const [file, source] of positive.files) {
    if (!changed.has(file)) assert.equal(negative.files.get(file), source);
  }
  for (const plant of negative.plants) {
    const line = negative.files.get(plant.file)!.split("\n")[plant.line - 1]!;
    const marker = {
      script: 'const planted: number = "incorrect";',
      "component-prop": '<Control :value="123"',
      "template-member": "value.nonexistent",
    }[plant.kind];
    assert.ok(line.includes(marker), `${plant.kind}: ${plant.file}:${plant.line}`);
  }
});

test("invalid scale dimensions refuse before constructing a fixture", () => {
  for (const options of [
    { sfcs: 50, features: 0 },
    { sfcs: 50, features: 25 },
    { sfcs: 50.5, features: 4 },
    { sfcs: 50, features: 4, rows: 0 },
  ])
    assert.throws(() => generateOptionsApiScaleFixture(options));
});
