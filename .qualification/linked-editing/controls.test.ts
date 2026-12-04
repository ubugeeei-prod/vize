import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { test } from "node:test";
import { assess, endpointNames, ratioBounds, type Sample } from "./assessment.ts";
import { assertShippingRows, cargoArtifacts } from "./source-build.ts";
import { assignmentSha, disposition, input, loadPlan } from "./plan.ts";
import { loadUntimed } from "./untimed.ts";
import { gitBlob, hash } from "./source-identity.ts";
import { readCallerFile } from "./driver-custody.ts";

test("frozen v3 assignment is reused byte-for-byte and contains all160 ordered sessions", () => {
  const plan = loadPlan();
  assert.equal(hash(input("assignment-160.json")), assignmentSha);
  assert.equal(plan.rows.length, 160);
  for (const cell of new Set(plan.rows.map((row) => row.cell))) {
    for (const [cohort, pairs] of [
      ["candidate", 12],
      ["aa", 4],
      ["hh", 4],
    ] as const) {
      const first = plan.rows.filter(
        (row) => row.cell === cell && row.cohort === cohort && row.pairPosition === 1,
      );
      assert.equal(first.length, pairs);
      assert.equal(first.filter((row) => row.logicalSide === "A").length, pairs / 2);
    }
  }
});
test("all image controls select the declared source and admission controls share head ELF", () => {
  const plan = loadPlan();
  for (const row of plan.rows) {
    const selected = disposition(row),
      side = row.cohort === "aa" ? "A" : row.cohort === "hh" ? "B" : row.logicalSide;
    if (row.cell.startsWith("image-")) {
      assert.equal(selected.native, undefined);
      assert.equal(selected.role, side === "A" ? "base" : "head");
    } else {
      assert.equal(selected.role, "head");
      assert.equal(selected.native, side === "B");
    }
  }
});
test("v4 ASCII tag corrections preserve genuine Unicode body and CRLF with actual UTF8 hashes", () => {
  const plan = loadPlan(),
    large = plan.fixtures.get("large-unicode-crlf-1024")!;
  assert.equal(large.before.length, 40998);
  assert.equal(large.after.length, 41000);
  assert(large.before.includes(Buffer.from("\r\n")));
  assert(large.before.includes(Buffer.from("😀")));
  assert(large.before.includes(Buffer.from("Card-q")));
  assert(!large.before.includes(Buffer.from("Card-é")));
  const text = large.before.toString();
  for (const range of (
    large.beforeRequest.result as {
      ranges: {
        start: { line: number; character: number };
        end: { line: number; character: number };
      }[];
    }
  ).ranges)
    assert.equal(
      text.split("\r\n")[range.start.line]!.slice(range.start.character, range.end.character),
      "Card-q",
    );
});
test("untimed closed corpus retains28 cases42 source executions255 RPC and171 linked queries", () => {
  const corpus = loadUntimed();
  assert.equal(corpus.cases.length, 28);
  assert.equal(
    corpus.corpusHash,
    "eba2e74bddcad064fb0e22b603bc50394d5367e943f5c9ca607272421dbb1bc3",
  );
});
const twelve = (a: string, b: string) => Array.from({ length: 12 }, () => ({ a, b }));
test("literal equality ties admit conditional nonincrease without jitter", () => {
  assert.equal(ratioBounds(twelve("65536", "65536")).state, "upper-bound-nonincreasing");
});
test("one ratio above one and another below is unresolved rather than proved regression", () => {
  const pairs = twelve("100", "99");
  pairs[7] = { a: "100", b: "101" };
  assert.equal(ratioBounds(pairs).state, "UNRESOLVED");
});
test("all lower ratios above one retain conditional median increase", () => {
  assert.equal(ratioBounds(twelve("100", "101")).state, "conditional-median-increase");
});
test("ratio order uses exact integers beyond double precision", () => {
  const pairs = twelve("9007199254740993", "9007199254740992");
  pairs[0] = { a: "9007199254740992", b: "9007199254740993" };
  assert.equal(ratioBounds(pairs).state, "UNRESOLVED");
});
test("missing pairs and zero/negative/noncanonical denominators refuse", () => {
  assert.throws(() => ratioBounds(twelve("1", "1").slice(1)));
  for (const value of ["0", "-1", "01", "1.1", "NaN"])
    assert.throws(() => ratioBounds(twelve(value, "1")));
});
test("all20 primary bounds are required and AA/HH cannot offset a primary hold", () => {
  const { rows } = loadPlan();
  const samples: Sample[] = rows.map((row) => ({
    row,
    values: Object.fromEntries(endpointNames.map((name) => [name, "100"])) as Sample["values"],
    sampling: null,
  }));
  assert.equal(assess(rows, samples).upperBoundsPass, true);
  const selected = samples.find(
    (sample) => sample.row.cohort === "candidate" && sample.row.logicalSide === "B",
  )!;
  selected.values.firstLinkedNs = "101";
  for (const sample of samples.filter((sample) => sample.row.cohort !== "candidate"))
    sample.values.firstLinkedNs = "1";
  const result = assess(rows, samples);
  assert.equal(result.bounds.length, 20);
  assert.equal(result.upperBoundsPass, false);
  assert.equal(result.performanceQualified, false);
  assert.equal(result.rootReviewRequired, true);
  assert.throws(() => assess(rows, samples.slice(1)));
  assert.throws(() => assess(rows, [...samples].reverse()));
});
test("family probability arithmetic and unchanged continuous-endpoint power are preregistered", () => {
  assert.equal(1 - 20 / 4096, 0.9951171875);
  assert.equal(1 - 40 / 4096, 0.990234375);
  assert.equal(1 / 4096, 0.000244140625);
});
const root = "/source",
  target = "/empty-target";
function artifact(name = "vize", kind = "bin") {
  const feature =
    name === "vize"
      ? ["default", "glyph", "maestro"]
      : ["default", "glyph", "native", "retained-program"];
  return {
    reason: "compiler-artifact",
    package_id: `${name} 0.1`,
    manifest_path: `${root}/crates/${name}/Cargo.toml`,
    target: {
      name,
      kind: [kind],
      src_path: `${root}/crates/${name}/src/${kind === "bin" ? "main" : "lib"}.rs`,
    },
    profile: {
      opt_level: "3",
      debuginfo: 0,
      debug_assertions: false,
      overflow_checks: false,
      test: false,
    },
    features: feature,
    filenames: [`${target}/release/${kind === "bin" ? "vize" : "libvize_maestro.rlib"}`],
    executable: kind === "bin" ? `${target}/release/vize` : null,
    fresh: false,
  };
}
const stream = (rows: unknown[]) =>
  Buffer.from(rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
const complete = () => [
  artifact(),
  artifact("vize_maestro", "lib"),
  { reason: "build-finished", success: true },
];
test("actual shipping metadata admits only complete release default CLI and Maestro artifacts", () => {
  assertShippingRows(cargoArtifacts(stream(complete())), root, target);
});
test("fresh/test/instrumented/experimental source artifacts refuse shipping credit", () => {
  for (const mutate of [
    (value: ReturnType<typeof artifact>) => {
      value.fresh = true;
    },
    (value: ReturnType<typeof artifact>) => {
      value.profile.test = true;
    },
    (value: ReturnType<typeof artifact>) => {
      value.features.push("profiling");
    },
    (value: ReturnType<typeof artifact>) => {
      value.features.push("experimental-source-navigation");
    },
    (value: ReturnType<typeof artifact>) => {
      value.profile.opt_level = "1";
    },
    (value: ReturnType<typeof artifact>) => {
      value.profile.debuginfo = 2;
    },
    (value: ReturnType<typeof artifact>) => {
      value.profile.debug_assertions = true;
    },
  ]) {
    const row = artifact();
    mutate(row);
    assert.throws(() =>
      assertShippingRows(cargoArtifacts(stream([row, ...complete().slice(1)])), root, target),
    );
  }
});
test("missing terminal marker, failed/extra/unknown/malformed Cargo stream refuses", () => {
  for (const rows of [
    complete().slice(0, 2),
    [...complete(), artifact()],
    [artifact(), { reason: "build-finished", success: false }],
    [{ reason: "unknown" }],
  ])
    assert.throws(() => cargoArtifacts(stream(rows)));
  assert.throws(() => cargoArtifacts(Buffer.from([255])));
  assert.throws(() => cargoArtifacts(Buffer.from("{\n")));
  assert.throws(() =>
    assertShippingRows(
      cargoArtifacts(stream([artifact(), artifact(), ...complete().slice(1)])),
      root,
      target,
    ),
  );
});
test("qualified FD kernel and Linux controls remain exact donor bytes", () => {
  assert.equal(
    hash(input("capture.ts")),
    "3f1f28364ab243ae25ded4a44590f17479eacf3d0f36711e266483444fc85b9f",
  );
  assert.equal(
    hash(input("capture.test.ts")),
    "5c3903fb8f574d5b65f6620737d00478449a7d8ff8439f4cade372f074b7d008",
  );
  assert.equal(
    fs.readFileSync(path.join(import.meta.dirname, "capture.test.ts"), "utf8").match(/test\(/gu)!
      .length,
    4,
  );
});
test("live caller validation reads actual helper bytes and refuses restored-mtime mutation", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "linked-caller-control-"))),
    file = path.join(root, "helper.ts"),
    original = Buffer.from("export const x = 1;\n");
  try {
    fs.writeFileSync(file, original, { mode: 0o644 });
    const before = fs.statSync(file);
    assert.deepEqual(
      readCallerFile(root, "helper.ts", gitBlob(original), "100644").bytes,
      original,
    );
    fs.writeFileSync(file, "export const x = 2;\n");
    fs.utimesSync(file, before.atime, before.mtime);
    assert.throws(() => readCallerFile(root, "helper.ts", gitBlob(original), "100644"));
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});
test("live caller validation refuses symlink substitution and traversal", () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "linked-caller-link-"))),
    original = Buffer.from("stable\n");
  try {
    fs.writeFileSync(path.join(root, "original.ts"), original);
    fs.symlinkSync("original.ts", path.join(root, "helper.ts"));
    assert.throws(() => readCallerFile(root, "helper.ts", gitBlob(original), "100644"));
    assert.throws(() => readCallerFile(root, "../original.ts", gitBlob(original), "100644"));
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});
