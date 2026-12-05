import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { test } from "node:test";
import { variants } from "./state.mjs";
import { CASES, catalog, source, metadataReference, summary } from "./catalog.mjs";
import { build, raw, common, publicLayout } from "./fixtures.mjs";
import {
  rawJSON,
  validateList,
  validateCapture,
  validateDifferential,
  validateCount,
  publicLayout as validateLayout,
  validateAnswers,
  validatePrivate,
  validatePrivateLog,
  validateRequirementFields,
} from "./capture-contract.mjs";
const temp = () =>
  realpathSync(mkdtempSync(path.join(os.tmpdir(), "vize-ordinary-capture-control-")));
function fixture(root, build, case_, suffix = "") {
  const dir = path.join(root, `${build.id}-${case_.id}${suffix}`);
  mkdirSync(dir);
  let packet,
    observed,
    positive,
    absolute = false;
  const src = source(case_);
  if (case_.operation === "ranked-metadata") {
    packet = JSON.stringify(metadataReference(case_));
    observed = summary(metadataReference(case_).events);
    positive = {
      entries: case_.rows,
      events: observed.count,
      instances: case_.duplicates ? 2 : case_.rows,
      repeat_summary: observed,
    };
    absolute = true;
  } else if (case_.operation === "ordinary-view") {
    const rows = [{ kind: 1, start: 0, end: Buffer.byteLength(src), text: "document" }];
    if (case_.rows) rows.push({ kind: 2, start: 0, end: Buffer.byteLength(src), text: "element" });
    if (case_.id === "index-merged-text")
      rows.push({ kind: 3, start: 0, end: Buffer.byteLength(src), text: "text" });
    if (["index-headers-16", "index-mixed-128", "index-wide-2048"].includes(case_.id))
      rows.push({ kind: 20, start: 0, end: 0, text: "attr" });
    if (["index-mixed-128", "index-wide-2048"].includes(case_.id))
      for (const kind of [4, 5, 6, 7]) rows.push({ kind, start: 0, end: 0, text: "" });
    packet = JSON.stringify(rows);
    observed = summary(rows);
    positive = {
      elements: case_.rows ? 1 : 0,
      text: case_.id === "index-merged-text" ? 1 : 0,
      parser_errors: case_.id === "index-template-error" ? 1 : 0,
      repeat_summary: observed,
    };
  } else {
    packet = `SYNTHETIC parser control only ${case_.id}`;
    observed = { count: 2, checksum: 13 };
    positive = {
      diagnostics: 1,
      multi_spaces: case_.default_registry ? 0 : 1,
      template_keys: case_.default_registry ? 1 : 0,
      alt_text: case_.default_registry ? 1 : 0,
      repeat_summary: observed,
    };
    absolute = !case_.default_registry;
  }
  const value = {
    ...common(build, case_, "capture"),
    status: "complete",
    packet_kind:
      case_.operation === "ranked-metadata"
        ? "metadata-events"
        : case_.operation === "ordinary-view"
          ? "query-events"
          : "debug-packet",
    absolute_reference: absolute,
    positive,
    observed,
    calls: 2,
  };
  for (const [name, bytes] of Object.entries({
    "source.txt": src,
    "cold.packet": packet,
    "repeat.packet": packet,
    "witness.json": JSON.stringify(value),
    ...(absolute ? { "absolute.packet": packet } : {}),
  }))
    writeFileSync(path.join(dir, name), bytes);
  return { dir, value, raw: raw(value) };
}
function capture(root, build, case_, suffix = "") {
  const row = fixture(root, build, case_, suffix);
  return validateCapture(row.raw, row.dir, build, case_);
}
function count(build, case_, capture) {
  const observed = capture.value.observed,
    metrics =
      build.mode === "normal"
        ? { calls: null, peak_bytes_over_start: null, live_bytes_change: null }
        : { calls: 0, peak_bytes_over_start: 0, live_bytes_change: 0 };
  return {
    ...common(build, case_, build.mode === "normal" ? "counter" : "count"),
    calls: 16,
    cold: { summary: observed, metrics },
    warm: {
      calls: 15,
      summary: { count: observed.count * 15, checksum: Math.imul(observed.checksum, 15) >>> 0 },
      metrics: { ...metrics },
    },
  };
}
test("strict oneJSONline/status/stderr and all16 catalog strata on all8 source/arch/mode ELFs", () => {
  for (const variant of variants()) {
    const built = build(variant);
    const value = {
      schema: 1,
      observer: "ordinary-markup-abi",
      command: "list",
      pointer_bits: built.bits,
      allocator: built.mode === "instrumented" ? "counting-system" : "system",
      instrumented: built.mode === "instrumented",
      public_layout: publicLayout(built),
      cases: catalog(),
    };
    validateList(raw(value), built);
    for (const change of [
      (row) => row.cases.pop(),
      (row) => row.cases.reverse(),
      (row) => (row.cases[0] = row.cases[1]),
      (row) => (row.cases[1].source += "x"),
      (row) => (row.pointer_bits = 32 + 64 - row.pointer_bits),
    ]) {
      const other = structuredClone(value);
      change(other);
      assert.throws(() => validateList(raw(other), built));
    }
  }
  for (const change of [
    (row) => (row.stdout += "{}\n"),
    (row) => (row.stdout = row.stdout.trimEnd()),
    (row) => (row.stderr = "warning"),
    (row) => (row.row.status = 7),
    (row) => (row.row.signal = "SIGKILL"),
    (row) => (row.row.error = "spawn"),
  ]) {
    const row = raw({});
    change(row);
    assert.throws(() => rawJSON(row));
  }
});
test("all128 named complete synthetic controls bind physically retained original70 cold+repeat and absolute metadata/Rule envelopes", () => {
  const dir = temp();
  try {
    const builds = variants().map(build),
      captures = builds.flatMap((built) => CASES.map((case_) => capture(dir, built, case_)));
    assert.equal(validateDifferential(captures, builds).length, 128);
    for (const rows of [
      captures.slice(1),
      [...captures].reverse(),
      [captures[0], ...captures.slice(0, -1)],
    ])
      assert.throws(() => validateDifferential(rows, builds));
    const case_ = CASES.at(-1),
      built = builds.at(-1),
      bad = fixture(dir, built, case_, "-changed");
    for (const name of ["cold.packet", "repeat.packet"])
      writeFileSync(path.join(bad.dir, name), "changed complete Debug bytes");
    const accepted = validateCapture(bad.raw, bad.dir, built, case_);
    assert.throws(() => validateDifferential([...captures.slice(0, -1), accepted], builds));
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("missing/extra/duplicate/wrong-source/partial packet, no-positive, false summary and symlink controls fail", () => {
  const dir = temp();
  try {
    const built = build(variants()[0]),
      case_ = CASES[8];
    for (const [index, change] of [
      (row) => rmSync(path.join(row.dir, "cold.packet")),
      (row) => writeFileSync(path.join(row.dir, "unexpected.packet"), "extra"),
      (row) => writeFileSync(path.join(row.dir, "repeat.packet"), "truncated"),
      (row) => writeFileSync(path.join(row.dir, "source.txt"), "wrong"),
      (row) => {
        row.value.status = "partial";
      },
      (row) => {
        row.value.observed.checksum++;
      },
      (row) => {
        row.value.positive.entries = 0;
      },
      (row) => {
        row.value.case_id = "other";
      },
      (row) => {
        rmSync(path.join(row.dir, "cold.packet"));
        symlinkSync("repeat.packet", path.join(row.dir, "cold.packet"));
      },
    ].entries()) {
      const row = fixture(dir, built, case_, `-${index}`);
      change(row);
      writeFileSync(path.join(row.dir, "witness.json"), JSON.stringify(row.value));
      assert.throws(() => validateCapture(raw(row.value), row.dir, built, case_));
    }
    const ordinary = fixture(dir, built, CASES[1], "-positive");
    ordinary.value.positive.text = 0;
    writeFileSync(path.join(ordinary.dir, "witness.json"), JSON.stringify(ordinary.value));
    assert.throws(() => validateCapture(raw(ordinary.value), ordinary.dir, built, CASES[1]));
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("exact1cold+15warm complete calls bind full capture summaries, zero genuine counters and signed live delta", () => {
  const dir = temp();
  try {
    for (const variant of variants()) {
      const built = build(variant),
        case_ = CASES[8],
        captured = capture(dir, built, case_),
        value = count(built, case_, captured);
      validateCount(raw(value), built, case_, captured);
      if (built.mode === "instrumented") {
        const signed = structuredClone(value);
        signed.cold.metrics.live_bytes_change = -1024;
        validateCount(raw(signed), built, case_, captured);
      }
      for (const change of [
        (row) => (row.calls = 15),
        (row) => (row.warm.calls = 16),
        (row) => (row.cold.summary = { count: 0, checksum: 0 }),
        (row) => (row.warm.summary.checksum ^= 1),
        (row) => (row.executable = "/foreign.elf"),
        (row) => (row.pointer_bits = 96 - row.pointer_bits),
        (row) => (row.cold.metrics.calls = built.mode === "normal" ? 0 : null),
        (row) => (row.cold.metrics.live_bytes_change = built.mode === "normal" ? -1 : 0.5),
        (row) => (row.cold.metrics.peak_bytes_over_start = built.mode === "normal" ? 0 : -1),
      ]) {
        const changed = structuredClone(value);
        change(changed);
        assert.throws(() => validateCount(raw(changed), built, case_, captured));
      }
      assert.throws(() => validateCount(raw(value), built, case_, { ...captured }));
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});
test("actual observed common ABI fields remain tied to source and target, no struct-copy or padding-neutrality claim", () => {
  for (const variant of variants()) {
    const built = build(variant),
      layout = publicLayout(built);
    validateLayout(layout, built);
    for (const change of [
      (row) => (row.requirements.bytes = built.role === "base" ? 5 : 3),
      (row) => (row.requirements.offsets = [0, 0, 1]),
      (row) => (row.ranked.bytes = built.bits === 64 ? 24 : 48),
      (row) => (row.ranked.align = 1),
    ]) {
      const bad = structuredClone(layout);
      change(bad);
      assert.throws(() => validateLayout(bad, built));
    }
  }
});

test("private all-byte query equality includes UTF8 interior and out-of-source offsets and full sibling membership", () => {
  const fixture = "<p>雪</p>";
  const row = {
    levels: [[{ kind: "element", start: 0 }]],
    answers: Array.from({ length: Buffer.byteLength(fixture) + 2 }, (_, offset) => ({
      offset,
      element: offset === 0 ? 0 : null,
      reference_element: offset === 0 ? 0 : null,
      siblings: offset === 0 ? [0, false] : null,
      reference_siblings: offset === 0 ? [0, false] : null,
      frozen: false,
      reference_frozen: false,
    })),
    positive_elements: 1,
  };
  validateAnswers(row, fixture);
  for (const change of [
    (r) => r.answers.pop(),
    (r) => r.answers.reverse(),
    (r) => (r.answers[0].reference_element = 1),
    (r) => (r.answers[0].reference_siblings = [0, true]),
    (r) => (r.answers[0].reference_frozen = true),
    (r) => (r.answers[0].siblings = [9, false]),
    (r) => (r.answers[0].element = r.answers[0].reference_element = 4),
    (r) => (r.answers.at(-1).element = r.answers.at(-1).reference_element = 0),
    (r) => (r.levels[0][0].kind = "invented"),
    (r) => (r.positive_elements = 0),
  ]) {
    const changed = structuredClone(row);
    change(changed);
    assert.throws(() => validateAnswers(changed, fixture));
  }
});
test("private named libtest completion cannot credit missing/failed/partial test output", () => {
  const dir = temp();
  try {
    const built = build(variants(true)[0]);
    for (const output of [
      "running0tests\ntest result: ok. 0 passed;0failed;",
      "test other::complete_index_and_layout ... ok\ntest result: ok. 1 passed; 0 failed; 0 ignored; 20 filtered out;",
      "test markup::l2::surface_index::observer_layout::complete_index_and_layout ... FAILED\ntest result: FAILED. 0 passed;1failed;",
    ]) {
      assert.throws(() => validatePrivate({ ...raw({}), stdout: output }, dir, built));
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("exact libtest grammar includes measured=0 and preserves incidental private setup duration without timing credit", () => {
  const stdout =
    '\nrunning 1 test\ntest markup::l2::surface_index::observer_layout::complete_index_and_layout ... \n{"synthetic":"receipt parser only"}\nok\n\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 4960 filtered out; finished in 0.42s\n\n';
  const row = { ...raw({}), stdout };
  assert.deepEqual(validatePrivateLog(row), { synthetic: "receipt parser only" });
  for (const changed of [
    stdout.replace("0 measured; ", ""),
    stdout.replace("1 passed", "0 passed"),
    stdout.replace("... ", "... FAILED"),
    stdout + "unexpected\n",
    stdout.replace("ok\n\ntest result", "ok\nother-test-output\n\ntest result"),
  ])
    assert.throws(() => validatePrivateLog({ ...row, stdout: changed }));
});

test("role-bound actual requirement inventory is BASE3 or HEAD5 including genuine new default-false fields", () => {
  for (const variant of variants(true)) {
    const built = build(variant),
      names = [
        "original_element_syntax",
        "original_jsx_template_phase",
        "original_listener_syntax",
        ...(built.role === "head" ? ["source_headers_only", "ordered_source_headers"] : []),
      ],
      fields = { names, offsets: names.map((_, i) => i), defaults: names.map(() => false) },
      requirements = publicLayout(built).requirements;
    validateRequirementFields(fields, requirements, built);
    for (const change of [
      (row) => row.names.reverse(),
      (row) => row.names.pop(),
      (row) => (row.offsets[1] = 0),
      (row) => (row.defaults[0] = true),
      (row) =>
        row.offsets.at(-1) === undefined ? null : (row.offsets[row.offsets.length - 1] = 99),
    ]) {
      const changed = structuredClone(fields);
      change(changed);
      assert.throws(() => validateRequirementFields(changed, requirements, built));
    }
  }
});
