/** Scratch qualification only; immutable sources and original caps stay untouched. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { assertTwin } from "./glyph-opening-measure.ts";

const baseSha = "ea036b317a5cc82caec22bfc930e3ededd15fd8a";
const headSha = "4146c3f682bdb798d6d6b2ac94bdd85346b07706";
const labels = ["base", "head", "base-twin", "head-twin"] as const;
const digest = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
const json = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const write = (file: string, value: unknown) =>
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
function git(root: string, args: string[]) {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}
const root = resolve(process.env.GITHUB_WORKSPACE ?? ".");
const evidence = join(root, "glyph-opening-evidence");
mkdirSync(evidence, { recursive: true });
if (process.argv[2] === "sources") {
  const driverSha = git(join(root, "driver"), ["rev-parse", "HEAD"]);
  assert.equal(driverSha, process.env.DRIVER_SHA, "driver checkout must equal github.workflow_sha");
  assert.equal(git(join(root, "driver"), ["status", "--porcelain", "--untracked-files=no"]), "");
  git(join(root, "head"), ["merge-base", "--is-ancestor", baseSha, headSha]);
  const sourceDateEpoch = git(join(root, "base"), ["show", "-s", "--format=%ct", "HEAD"]);
  const sources = Object.fromEntries(
    ["base", "head"].map((role) => {
      const source = join(root, role);
      const sha = git(source, ["rev-parse", "HEAD"]);
      assert.equal(sha, role === "base" ? baseSha : headSha);
      assert.equal(git(source, ["status", "--porcelain", "--untracked-files=no"]), "");
      return [
        role,
        {
          sha,
          tree: git(source, ["rev-parse", "HEAD^{tree}"]),
          cargo: digest(join(source, "Cargo.toml")),
          lock: digest(join(source, "Cargo.lock")),
          formatterCaps: digest(
            join(source, "docs/davinci/plan/formatter-instruction-budgets.toml"),
          ),
          stageCaps: digest(join(source, "docs/davinci/plan/instruction-budgets.toml")),
        },
      ];
    }),
  );
  assert.equal(sources.base.cargo, sources.head.cargo);
  assert.equal(sources.base.lock, sources.head.lock);
  assert.equal(sources.base.formatterCaps, sources.head.formatterCaps);
  assert.equal(sources.base.stageCaps, sources.head.stageCaps);
  write(join(evidence, "sources.json"), {
    baseSha,
    headSha,
    sourceDateEpoch,
    sources,
    driver: driverSha,
    node: process.version,
    uname: spawnSync("uname", ["-a"], { encoding: "utf8" }).stdout,
  });
} else if (process.argv[2] === "instructions") {
  const out = resolve(process.argv[3]);
  for (const role of ["base", "head"]) {
    const source = join(root, role);
    assert.equal(git(source, ["rev-parse", "HEAD"]), role === "base" ? baseSha : headSha);
    assert.equal(git(source, ["status", "--porcelain", "--untracked-files=no"]), "");
  }
  const pair = json(join(out, "pair.json"));
  assert.equal(pair.baseSha, baseSha);
  assert.equal(pair.headSha, headSha);
  assert.equal(pair.sourceDateEpoch, json(join(evidence, "sources.json")).sourceDateEpoch);
  const sides = Object.fromEntries(
    labels.map((label) => [label, json(join(out, label, "side.json"))]),
  );
  assertTwin("base", sides.base, sides["base-twin"]);
  assertTwin("head", sides.head, sides["head-twin"]);
  const rows = Object.keys(sides.base.rows).sort();
  // 104 original stage rows, four original formatter rows, two SFC controls.
  assert.equal(rows.length, 110);
  for (const label of labels) {
    assert.deepEqual(Object.keys(sides[label].rows).sort(), rows);
    const source = label.startsWith("base") ? baseSha : headSha;
    for (const [suite, count] of [
      ["stages", 104],
      ["formatter", 4],
      ["sfc", 2],
    ] as const) {
      const measured = json(join(out, label, suite, "measurement/measurement.json"));
      assert.equal(measured.source_commit, source);
      assert.equal(measured.runs.length, 3);
      for (const run of measured.runs) assert.equal(Object.keys(run).length, count);
    }
    const identity = json(join(out, label, "cli/identity.json"));
    assert.equal(identity.source, source);
    assert.equal(identity.profile, "release");
    assert.equal(identity.sha256, digest(join(out, label, "cli/vize")));
  }
  for (const role of ["base", "head"])
    assert.equal(
      json(join(out, role, "cli/identity.json")).sha256,
      json(join(out, `${role}-twin`, "cli/identity.json")).sha256,
    );
  const changes = rows
    .filter((id) => sides.head.rows[id].instructions !== sides.base.rows[id].instructions)
    .map((id) => ({
      id,
      base: sides.base.rows[id].instructions,
      head: sides.head.rows[id].instructions,
    }));
  const increases = changes.filter((row) => row.head > row.base);
  write(join(evidence, "instruction-comparison.json"), {
    pair,
    rows: rows.length,
    changes,
    increases,
  });
  assert.deepEqual(increases, [], "every original row must remain at or below frozen base");
  for (const [name, before] of Object.entries(sides.base.sizes))
    assert.ok(sides.head.sizes[name] <= Number(before), `${name}: shipped binary size increased`);
} else if (process.argv[2] === "clippy") {
  type Diagnostic = { code: { code: string } | null; spans: Array<{ file_name: string }> };
  const packets: Record<string, Diagnostic[]> = {};
  const statuses: Record<string, number | null> = {};
  for (const role of ["base", "head"]) {
    const source = join(root, role);
    // A common original integration target exists on both frozen sources.
    // This does not pretend that the new test target exists on frozen base.
    const args = [
      "clippy",
      "-p",
      "vize_glyph",
      "--lib",
      "-p",
      "vize_l1",
      "--test",
      "surface_fidelity",
      "--locked",
      "--message-format=json",
      "--",
      "-D",
      "warnings",
    ];
    const result = spawnSync("cargo", args, {
      cwd: source,
      encoding: "utf8",
      maxBuffer: 128 * 1024 * 1024,
    });
    writeFileSync(join(evidence, `${role}-clippy.stdout`), result.stdout ?? "", { flag: "wx" });
    writeFileSync(join(evidence, `${role}-clippy.stderr`), result.stderr ?? "", { flag: "wx" });
    assert.equal(result.error, undefined);
    assert.equal(result.signal, null);
    statuses[role] = result.status;
    packets[role] = result.stdout
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .filter(
        (message) => message.reason === "compiler-message" && message.message.level === "error",
      )
      .map((message) => JSON.parse(JSON.stringify(message.message).replaceAll(source, "<source>")));
  }
  write(join(evidence, "clippy-common-target.json"), {
    statuses,
    packets,
    localNewTargetControl: "separate local receipt retained; common-target reproduction only",
  });
  assert.equal(statuses.base, statuses.head);
  assert.deepEqual(packets.base, packets.head);
  if (statuses.base !== 0) {
    assert.equal(packets.base.length, 3, "unexpected errors cannot become baseline credit");
    for (const packet of packets.base) {
      assert.equal(packet.code?.code, "unfulfilled_lint_expectations");
      assert.ok(packet.spans.length > 0);
      assert.ok(
        packet.spans.every(
          (span) =>
            span.file_name === "tests/davinci_test_support/src/css_multi_value_reference.rs",
        ),
      );
    }
  }
} else assert.fail("expected sources, instructions or clippy");
