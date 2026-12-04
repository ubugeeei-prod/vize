/** Exact committed fixture registration controls; no performance collection. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const originalBase = "ea036b317a5cc82caec22bfc930e3ededd15fd8a";
const originalHead = "4146c3f682bdb798d6d6b2ac94bdd85346b07706";
const base = "93c3cd377d4cad36fa1f1a24c646fb79f178204c";
const head = "17b167a1236868a5bbb67379ebc5092c003c60cf";
const registration = [
  "tests/_fixtures/differential/formatter-history/current-dynamic-attribute-owner-manifest.json",
  "tests/_fixtures/differential/formatter-history/dynamic-attribute-snapshot-authority.json",
  "tests/_fixtures/differential/formatter-history/prepared-inputs/template-current-dynamic-attribute-barriers/input.vue.txt",
  "tests/_fixtures/differential/formatter-history/source-witnesses/history_template_dynamic_attribute_barriers.cc87.snap.txt",
  "tests/_fixtures/differential/formatter-history/source-witnesses/template_runtime_semantics.cc87.rs.txt",
  "tests/differential/formatter-dynamic-attribute-snapshot.ts",
  "tests/differential/formatter-history-source-artifact.ts",
  "tests/tooling/differential-formatter-api-execution.test.mjs",
  "tests/tooling/differential-formatter-dynamic-attribute-snapshot.test.mjs",
  "tools/config/byte-custody.tsv",
];
const root = resolve(process.env.GITHUB_WORKSPACE ?? ".");
const driver = join(root, "driver");
function git(source: string, args: string[]) {
  const result = spawnSync("git", ["--no-replace-objects", ...args], {
    cwd: source,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
function gitBytes(source: string, args: string[]) {
  const result = spawnSync("git", ["--no-replace-objects", ...args], {
    cwd: source,
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(result.status, 0, result.stderr.toString());
  return result.stdout;
}
assert.equal(git(driver, ["rev-parse", "HEAD"]), process.env.DRIVER_SHA);
assert.equal(git(driver, ["status", "--porcelain", "--untracked-files=no"]), "");
assert.equal(
  realpathSync(fileURLToPath(import.meta.url)),
  realpathSync(join(driver, "tools/benchmarks/scripts/glyph-opening-functional-sources.ts")),
);
const controller = "tools/benchmarks/scripts/glyph-opening-functional-sources.ts";
assert.equal(git(driver, ["ls-files", "--error-unmatch", "--", controller]), controller);
assert(
  readFileSync(fileURLToPath(import.meta.url)).equals(
    gitBytes(driver, ["show", `HEAD:${controller}`]),
  ),
);
assert.equal(process.env.BASE_SHA, base);
assert.equal(process.env.HEAD_SHA, head);
git(join(root, "head"), ["merge-base", "--is-ancestor", originalBase, originalHead]);
const sources: Record<string, unknown> = {};
const deltas: Record<string, string> = {};
for (const [role, parent, first, expected] of [
  ["base", originalBase, "551530e2d0a1516f42a56b017c37e5caccff1c59", base],
  ["head", originalHead, "ae4b8d0cf52976d686469b1d00c08d3613e84259", head],
]) {
  const source = join(root, role);
  assert.equal(git(source, ["rev-parse", "HEAD"]), expected);
  assert.equal(git(source, ["show", "-s", "--format=%P", "HEAD"]), first);
  assert.equal(git(source, ["show", "-s", "--format=%P", first]), parent);
  assert.deepEqual(git(source, ["diff", "--name-only", first, expected]).split("\n"), [
    "tools/config/byte-custody.tsv",
  ]);
  assert.equal(git(source, ["status", "--porcelain", "--untracked-files=no"]), "");
  assert.deepEqual(
    git(source, ["diff", "--name-only", parent, expected]).split("\n"),
    registration,
  );
  deltas[role] = git(source, ["diff", "--raw", "--abbrev=40", parent, expected]);
  assert.equal(
    git(source, [
      "diff",
      "--name-only",
      parent,
      expected,
      "--",
      "Cargo.toml",
      "Cargo.lock",
      ".cargo",
      "rust-toolchain.toml",
      "crates",
      "davinci",
      "upstream",
      "tools/benchmarks",
    ]),
    "",
  );
  const ledger = "tools/config/byte-custody.tsv";
  const priorLedger = gitBytes(source, ["show", `${parent}:${ledger}`]);
  const finalLedger = gitBytes(source, ["show", `${expected}:${ledger}`]);
  const target = "crates/vize_glyph/tests/template_runtime_semantics.rs";
  const marker = Buffer.from(`${target}\t`);
  assert.equal(priorLedger.indexOf(marker), -1);
  const start = finalLedger.indexOf(marker);
  assert(start > 0 && finalLedger[start - 1] === 10);
  const end = finalLedger.indexOf(10, start) + 1;
  assert(end > start && finalLedger.indexOf(marker, start + 1) < 0);
  assert(
    Buffer.concat([finalLedger.subarray(0, start), finalLedger.subarray(end)]).equals(priorLedger),
    "all unrelated custody rows must remain byte-exact",
  );
  assert.deepEqual(
    finalLedger
      .subarray(start, end - 1)
      .toString()
      .split("\t"),
    [
      target,
      "sha256:b9cd9ba15906129219c344034b95d061eadcc6f19015c7f9d00c6509d44b85c4,blob:ab05f7f3c8635eee5400b936f7f50a26b1459f05",
      "enforced",
      "tests/_fixtures/differential/formatter-history/current-dynamic-attribute-owner-manifest.json tests/_fixtures/differential/formatter-history/dynamic-attribute-snapshot-authority.json",
    ],
  );
  const retained: Record<string, string> = {};
  for (const file of [
    "tests/_fixtures/differential/formatter-history/prepared-manifest.json",
    "tests/_fixtures/differential/formatter-history/fix-history-audit.json",
    "crates/vize_glyph/tests/template_runtime_semantics.rs",
    "crates/vize_glyph/tests/snapshots/history_template_dynamic_attribute_barriers.snap.txt",
    "docs/davinci/plan/instruction-budgets.toml",
    "docs/davinci/plan/formatter-instruction-budgets.toml",
    "tools/benchmarks/crates/davinci_harness/src/stage.rs",
  ]) {
    retained[file] = git(source, ["rev-parse", `${expected}:${file}`]);
    assert.equal(retained[file], git(source, ["rev-parse", `${parent}:${file}`]));
  }
  const api = "tests/tooling/differential-formatter-api-execution.test.mjs";
  const before = gitBytes(source, ["show", `${parent}:${api}`]);
  const after = gitBytes(source, ["show", `${expected}:${api}`]);
  assert(
    after.subarray(0, before.length).equals(before),
    "original API assertion prefix bytes changed",
  );
  sources[role] = {
    sha: expected,
    parent: first,
    originalParent: parent,
    tree: git(source, ["rev-parse", "HEAD^{tree}"]),
    retained,
    originalAPItestPrefixExact: true,
  };
}
assert.equal(
  deltas.base,
  deltas.head,
  "same ten-path/mode/before-and-after blob delta on both sides",
);
const evidence = join(root, "glyph-opening-evidence");
mkdirSync(evidence, { recursive: true });
writeFileSync(
  join(evidence, "sources.json"),
  JSON.stringify(
    {
      baseSha: base,
      headSha: head,
      originalNativePair: { baseSha: originalBase, headSha: originalHead },
      scope:
        "functional-only committed fixture registration controls; original native observations retain exact original source refs; Git HEAD embedding means no new ELF-byte equivalence claim",
      sourceDateEpoch: git(join(root, "base"), ["show", "-s", "--format=%ct", originalBase]),
      registration,
      deltas,
      sources,
      driver: process.env.DRIVER_SHA,
      controllerSha256: createHash("sha256")
        .update(readFileSync(fileURLToPath(import.meta.url)))
        .digest("hex"),
      node: process.version,
      uname: spawnSync("uname", ["-a"], { encoding: "utf8" }).stdout,
    },
    null,
    2,
  ) + "\n",
  { flag: "wx" },
);
