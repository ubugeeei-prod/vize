import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { beforeRoleNames } from "../../.x/support/role-move-source.ts";
import { main as nativePhaseMain } from "../../.x/benchmarks/scripts/typechecker-native-phases.mjs";
import {
  assertSavedNativeProjection,
  nativeVueCheckName,
  nativeVueSources,
} from "../../.x/benchmarks/scripts/typechecker-native-phase-membership.mjs";

const fixturePath = "tests/_fixtures/ci/native-phase-membership-original.json";
const file = new URL(`../../${fixturePath}`, import.meta.url);
const stat = fs.lstatSync(file);
assert(stat.isFile() && (stat.mode & 0o777) === 0o644);
const bytes = fs.readFileSync(file);
const sha = (body) => createHash("sha256").update(body).digest("hex");
assert.equal(sha(bytes), "d494f2b1a078e95258b88e37e0f205d118cac703c3288c8e4d12eeb0dd05c05d");
const fixture = JSON.parse(bytes);
assert.equal(fixture.schema, 1);
assert.equal(fixture.sourceSha, "6be9ffbbca772b49c76dfae80282349d5f662716");

const phaseDriver = ".x/benchmarks/scripts/typechecker-native-phases.mjs";
const phaseRunner = ".x/benchmarks/scripts/typechecker-native-phase-runner.mjs";
// The build-info observer adds two provenance hashes. This exact 51-byte
// spelling delta is independent of the immutable original membership law.
const provenanceClause = [
  '    ...["graph-archive", "profile-replay", "profile-corpus", "source-custody"].flatMap((name) => [\n',
  '    ...[\n      "graph-archive",\n      "profile-replay",\n      "profile-corpus",\n      "source-custody",\n      "build-info",\n    ].flatMap((name) => [\n',
];
assert.equal(Buffer.byteLength(provenanceClause[1]) - Buffer.byteLength(provenanceClause[0]), 51);

// Compose only the explicit one-checker invocation and its two provenance
// fields. The original fixture, whole-source byte equality and all other
// membership/freshness clauses remain authenticated independently.
const workerClauses = new Map([
  [
    phaseRunner,
    [
      [
        "        wrapped ? wrapper : binaries.native.measuredPath,\n        ...mode.args,\n",
        '        wrapped ? wrapper : binaries.native.measuredPath,\n        // Phase capture fixes native workers independently of frontend/shard\n        // concurrency. The unsharded production default is eight workers.\n        "--checkers",\n        "1",\n        ...mode.args,\n',
      ],
      [
        "        excludedFromTimings: true,\n",
        "        requestedNativeCheckers: 1,\n        excludedFromTimings: true,\n",
      ],
    ],
  ],
  [
    phaseDriver,
    [
      [
        "      availableParallelism: os.availableParallelism(),\n",
        "      availableParallelism: os.availableParallelism(),\n      nativeCheckersPerProcess: 1,\n",
      ],
    ],
  ],
]);

function invertDriver(entry, current) {
  const clauses = [...entry.forwardClauses];
  if (entry.file === phaseDriver) clauses.push(provenanceClause);
  clauses.push(...(workerClauses.get(entry.file) ?? []));
  // Only the Linux x64 package location moves. Invert the exact change
  // before comparing the entire driver with the immutable source.
  if (entry.file === phaseDriver) {
    clauses.push([
      '          "node_modules/@typescript",\n          `typescript-${process.platform}-${process.arch}`,\n',
      '          process.platform === "linux" && process.arch === "x64"\n            ? "tests/node_modules/historical-checker-linux-x64"\n            : `node_modules/@typescript/typescript-${process.platform}-${process.arch}`,\n',
    ]);
  }
  for (const [before, after] of clauses.reverse()) {
    assert.equal(current.split(after).length, 2, entry.file);
    current = current.replace(after, before);
  }
  assert.deepEqual(Buffer.from(current), Buffer.from(entry.rawBase64, "base64"), entry.file);
}

void test("native phase driver executes its existing complete parser, protocol and corpus selftests", () => {
  nativePhaseMain(["--self-test"]);
});

void test("actual selected TypeScript and JavaScript native owners match complete saved byte witnesses", () => {
  for (const entry of fixture.cases) {
    const shards = [entry.selectedNativeShard];
    assert.equal(nativeVueCheckName(entry.authored, shards), entry.expectedNativeName);
    assertSavedNativeProjection(entry.saved, shards);
    assert.deepEqual([...nativeVueSources(shards)], [entry.authored]);
  }
});

void test("same exact native owner in multiple programs and shared helpers retain all byte checks", () => {
  const entry = fixture.cases[1];
  const shard = entry.selectedNativeShard;
  const shards = [shard, structuredClone(shard)];
  assert.equal(nativeVueCheckName(entry.authored, shards), entry.expectedNativeName);
  assertSavedNativeProjection(entry.saved, shards);
  assertSavedNativeProjection(fixture.shared.saved, fixture.shared.selectedShards);
});

void test("actual packet mutations refuse missing, dual, unknown and unsupported checker names", () => {
  for (const entry of fixture.cases) {
    const shard = entry.selectedNativeShard;
    assert.throws(() => nativeVueCheckName(entry.authored, [{ ...shard, members: [] }]));
    const other = entry.expectedNativeName.endsWith(".__vize_javascript__.ts")
      ? `${entry.authored}.ts`
      : `${entry.authored}.__vize_javascript__.ts`;
    const alternate = {
      ...shard.members[0],
      path: join(shard.cwd, other),
    };
    assert.throws(() =>
      nativeVueCheckName(entry.authored, [{ ...shard, members: [...shard.members, alternate] }]),
    );
    for (const suffix of [".__vize_foreign__.ts", ".tsx", ".__vize_javascript__.tsx"]) {
      const foreign = { ...shard.members[0], path: join(shard.cwd, entry.authored + suffix) };
      assert.throws(() => nativeVueCheckName(entry.authored, [{ ...shard, members: [foreign] }]));
      assert.throws(() =>
        nativeVueCheckName(entry.authored, [{ ...shard, members: [...shard.members, foreign] }]),
      );
    }
    assert.throws(() =>
      assertSavedNativeProjection({ ...entry.saved, file: "foreign.virtual.ts" }, [shard]),
    );
  }
});

void test("one changed hash or byte count in any captured native match still refuses", () => {
  for (const entry of fixture.cases) {
    for (const changes of [{ bytes: entry.saved.bytes + 1 }, { sha256: "0".repeat(64) }]) {
      const changed = {
        ...entry.selectedNativeShard,
        members: [{ ...entry.selectedNativeShard.members[0], ...changes }],
      };
      assert.throws(() =>
        assertSavedNativeProjection(entry.saved, [entry.selectedNativeShard, changed]),
      );
    }
  }
  assert.throws(() => assertSavedNativeProjection(fixture.shared.saved, []));
});

void test("complete original runner and phase provenance source invert with every other gate intact", () => {
  for (const entry of fixture.originalDrivers) {
    const original = Buffer.from(entry.rawBase64, "base64");
    assert.equal(original.toString("base64"), entry.rawBase64);
    assert.equal(original.length, entry.bytes);
    assert.equal(sha(original), entry.sha256);
    assert.equal(entry.mode, "100644");
    const current = beforeRoleNames(
      fs.readFileSync(new URL(`../../${entry.file}`, import.meta.url), "utf8"),
    );
    invertDriver(entry, current);
  }
});

for (const [path, clauses] of workerClauses) {
  const entry = fixture.originalDrivers.find((row) => row.file === path);
  assert(entry);
  const current = beforeRoleNames(
    fs.readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"),
  );
  for (const [index, [before, after]] of clauses.entries()) {
    for (const [kind, changed] of [
      ["missing", current.replace(after, before)],
      ["duplicate", current.replace(after, after + after)],
      ["foreign count", current.replace(after, after.replace(/\b1\b/u, "8"))],
      ["unrelated bytes", current + "\n// foreign source\n"],
    ]) {
      void test(`one-checker source inversion refuses ${path}/${index}/${kind}`, () => {
        assert.notEqual(changed, current);
        assert.throws(() => invertDriver(entry, changed));
      });
    }
  }
}

const phaseEntry = fixture.originalDrivers.find((entry) => entry.file === phaseDriver);
assert(phaseEntry);
const phaseSource = fs.readFileSync(new URL(`../../${phaseDriver}`, import.meta.url), "utf8");
const [beforeProvenance, afterProvenance] = provenanceClause;
for (const [name, changed] of [
  ["missing", phaseSource.replace(afterProvenance, beforeProvenance)],
  ["duplicate clause", phaseSource.replace(afterProvenance, afterProvenance + afterProvenance)],
  ["duplicate helper", phaseSource.replace('"build-info",', '"build-info",\n      "build-info",')],
  ["renamed helper", phaseSource.replace('"build-info"', '"unknown-helper"')],
  [
    "reordered helpers",
    phaseSource.replace(
      '"profile-replay",\n      "profile-corpus"',
      '"profile-corpus",\n      "profile-replay"',
    ),
  ],
  ["one missing byte", phaseSource.replace(afterProvenance, afterProvenance.slice(1))],
  ["one extra byte", phaseSource.replace('      "build-info"', '       "build-info"')],
  [
    "adjacent hash prefix",
    phaseSource.replace('"typechecker-native-" + name', '"unknown-prefix-" + name'),
  ],
  [
    "independent incremental gate",
    phaseSource.replace("incrementalCache: true", "incrementalCache: false"),
  ],
]) {
  void test(`complete phase source inversion rejects ${String(name)}`, () => {
    assert.notEqual(changed, phaseSource);
    assert.throws(() => invertDriver(phaseEntry, changed));
  });
}
