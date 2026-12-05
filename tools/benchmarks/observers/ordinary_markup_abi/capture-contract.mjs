import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import { CASES, catalog, source, metadataReference, summary } from "./catalog.mjs";
import { keys, integer, hash, LAYOUT_TEST } from "./state.mjs";
import { bytesAt, receipt } from "./custody.mjs";
import { requireBuild } from "./build-contract.mjs";
const approved = new WeakSet();
const freeze = (value) => {
  if (value && typeof value === "object") {
    for (const row of Object.values(value)) freeze(row);
    Object.freeze(value);
  }
  return value;
};
export function rawJSON(raw) {
  assert.equal(raw.row.error, null);
  assert.equal(raw.row.signal, null);
  assert.equal(raw.row.status, 0);
  integer(raw.row.child_pid, 1);
  assert.equal(typeof raw.stdout, "string");
  assert.equal(raw.stderr, "");
  const lines = raw.stdout.split("\n");
  assert.equal(lines.length, 2, "exactly one complete JSON line");
  assert.equal(lines[1], "");
  assert(lines[0].length > 0);
  return JSON.parse(lines[0]);
}
export function publicLayout(value, build) {
  keys(value, "requirements ranked");
  keys(value.requirements, "bytes align offsets");
  keys(value.ranked, "bytes align");
  assert.equal(value.requirements.bytes, build.role === "base" ? 3 : 5);
  assert.equal(value.requirements.align, 1);
  assert.equal(value.requirements.offsets.length, 3);
  assert.equal(new Set(value.requirements.offsets).size, 3);
  for (const offset of value.requirements.offsets) integer(offset);
  assert(value.requirements.offsets.every((offset) => offset < value.requirements.bytes));
  assert.equal(value.ranked.bytes, build.bits === 64 ? 48 : 24);
  assert.equal(value.ranked.align, build.bits / 8);
  return value;
}
function common(value, command, build, case_) {
  requireBuild(build);
  assert.equal(value.schema, 1);
  assert.equal(value.observer, "ordinary-markup-abi");
  assert.equal(value.command, command);
  assert.equal(value.pointer_bits, build.bits);
  assert.equal(value.instrumented, build.mode === "instrumented");
  assert.equal(value.allocator, build.mode === "instrumented" ? "counting-system" : "system");
  publicLayout(value.public_layout, build);
  if (case_) {
    assert.deepEqual(value.case, case_);
    assert.equal(value.case_id, case_.id);
    assert.equal(value.executable, build.runtime);
  }
}
export function validateList(raw, build) {
  const value = rawJSON(raw);
  keys(value, "schema observer command pointer_bits allocator instrumented public_layout cases");
  common(value, "list", build);
  assert.deepEqual(value.cases, catalog());
  return value;
}
const COMMON =
  "schema observer command case_id case pointer_bits allocator instrumented executable public_layout";
export function validateSummary(value) {
  keys(value, "count checksum");
  integer(value.count);
  integer(value.checksum);
  assert(value.checksum <= 0xffffffff);
}
function events(rows, fixture) {
  assert(Array.isArray(rows));
  const bytes = Buffer.from(fixture);
  for (const row of rows) {
    keys(row, "kind start end text");
    integer(row.kind, 1);
    assert.equal(typeof row.text, "string");
    for (const key of ["start", "end"]) {
      integer(row[key]);
      assert(row[key] <= bytes.length);
      assert(row[key] === bytes.length || (bytes[row[key]] & 0xc0) !== 0x80);
    }
    assert(row.start <= row.end);
  }
  return rows;
}
export function validateCapture(raw, dir, build, case_) {
  assert.deepEqual(
    case_,
    CASES.find((row) => row.id === case_.id),
  );
  const value = rawJSON(raw);
  keys(value, `${COMMON} status packet_kind absolute_reference positive observed calls`);
  common(value, "capture", build, case_);
  assert.equal(value.status, "complete");
  assert.equal(value.calls, 2);
  const absolute =
    case_.operation === "ranked-metadata" ||
    (case_.operation === "public-linter" && !case_.default_registry);
  const expected = [
    "source.txt",
    "cold.packet",
    "repeat.packet",
    "witness.json",
    ...(absolute ? ["absolute.packet"] : []),
  ].sort();
  assert.deepEqual(readdirSync(dir).sort(), expected);
  const artifacts = Object.fromEntries(expected.map((name) => [name, bytesAt(dir, name)]));
  assert.deepEqual(artifacts["source.txt"], Buffer.from(source(case_)));
  assert.deepEqual(JSON.parse(artifacts["witness.json"].toString("utf8")), value);
  assert(artifacts["cold.packet"].length > 0);
  assert(artifacts["cold.packet"].equals(artifacts["repeat.packet"]));
  assert.equal(value.absolute_reference, absolute);
  validateSummary(value.observed);
  assert.deepEqual(value.positive.repeat_summary, value.observed);
  if (absolute) assert(artifacts["cold.packet"].equals(artifacts["absolute.packet"]));
  if (case_.operation === "ordinary-view") {
    assert.equal(value.packet_kind, "query-events");
    keys(value.positive, "elements text parser_errors repeat_summary");
    const rows = events(JSON.parse(artifacts["cold.packet"]), source(case_));
    assert.deepEqual(summary(rows), value.observed);
    assert.equal(rows.filter((row) => row.kind === 1).length, 1);
    assert.equal(rows.filter((row) => row.kind === 2).length, value.positive.elements);
    assert.equal(rows.filter((row) => row.kind === 3).length, value.positive.text);
    integer(value.positive.parser_errors);
    if (case_.rows > 0) integer(value.positive.elements, 1);
    else {
      assert.equal(value.positive.elements, 0);
      assert.equal(value.positive.text, 0);
      assert.equal(rows.length, 1);
    }
    if (["index-headers-16", "index-mixed-128", "index-wide-2048"].includes(case_.id))
      assert(
        rows.some((row) => row.kind >= 20 && row.kind <= 24),
        "positive ordinary binding query",
      );
    if (["index-mixed-128", "index-wide-2048"].includes(case_.id))
      for (const kind of [4, 5, 6, 7])
        assert(
          rows.some((row) => row.kind === kind),
          "actual Full conditional/list/interpolation/directive callbacks",
        );
    if (case_.id === "index-merged-text") integer(value.positive.text, 1);
    if (case_.id === "index-template-error") integer(value.positive.parser_errors, 1);
  } else if (case_.operation === "ranked-metadata") {
    assert.equal(value.packet_kind, "metadata-events");
    keys(value.positive, "entries events instances repeat_summary");
    const reference = metadataReference(case_);
    assert.deepEqual(JSON.parse(artifacts["cold.packet"]), reference);
    assert.deepEqual(summary(reference.events), value.observed);
    assert.equal(value.positive.entries, case_.rows);
    assert.equal(value.positive.events, reference.events.length);
    assert.equal(value.positive.instances, case_.duplicates ? 2 : case_.rows);
  } else {
    assert.equal(value.packet_kind, "debug-packet");
    keys(value.positive, "diagnostics multi_spaces template_keys alt_text repeat_summary");
    for (const name of ["diagnostics", "multi_spaces", "template_keys", "alt_text"])
      integer(value.positive[name]);
    integer(value.positive.diagnostics, 1);
    if (case_.default_registry) {
      integer(value.positive.template_keys, 1);
      integer(value.positive.alt_text, 1);
    } else integer(value.positive.multi_spaces, 1);
    assert.equal(value.observed.count, value.positive.diagnostics * 2);
  }
  const result = {
    build_id: build.id,
    case_id: case_.id,
    value,
    dir,
    files: Object.fromEntries(expected.map((name) => [name, receipt(path.join(dir, name))])),
  };
  freeze(result);
  approved.add(result);
  return result;
}
export function validateDifferential(captures, builds) {
  assert.equal(captures.length, 128);
  let index = 0;
  for (const build of builds)
    for (const case_ of CASES) {
      const row = captures[index++];
      assert(approved.has(row));
      assert.equal(row.build_id, build.id);
      assert.equal(row.case_id, case_.id);
    }
  for (const case_ of CASES) {
    const anchor = captures.find(
      (row) => row.build_id === "base-native64-normal" && row.case_id === case_.id,
    );
    assert(approved.has(anchor));
    for (const row of captures.filter((row) => row.case_id === case_.id)) {
      for (const name of ["source.txt", "cold.packet", "repeat.packet"]) {
        assert.equal(
          row.files[name].sha256,
          anchor.files[name].sha256,
          `physically retained original70 cross-source complete packet: ${row.build_id}/${case_.id}/${name}`,
        );
        assert.equal(row.files[name].bytes, anchor.files[name].bytes);
      }
      assert.deepEqual(row.value.observed, anchor.value.observed);
    }
  }
  return captures.map((row) => ({
    build_id: row.build_id,
    case_id: row.case_id,
    reference: captures.find(
      (anchor) => anchor.build_id === "base-native64-normal" && anchor.case_id === row.case_id,
    ).files["cold.packet"],
    authority:
      "original70 complete cold+repeat differential; private index descent and metadata/Rule absolute controls remain separate",
  }));
}
export function validateCount(raw, build, case_, capture) {
  assert(approved.has(capture) && capture.build_id === build.id && capture.case_id === case_.id);
  const value = rawJSON(raw);
  keys(value, `${COMMON} calls cold warm`);
  common(value, build.mode === "normal" ? "counter" : "count", build, case_);
  assert.equal(value.calls, 16);
  for (const arm of ["cold", "warm"]) {
    const row = value[arm];
    keys(row, arm === "cold" ? "summary metrics" : "calls summary metrics");
    if (arm === "warm") assert.equal(row.calls, 15);
    validateSummary(row.summary);
    assert.deepEqual(
      row.summary,
      arm === "cold"
        ? capture.value.observed
        : {
            count: capture.value.observed.count * 15,
            checksum: Math.imul(capture.value.observed.checksum, 15) >>> 0,
          },
    );
    keys(row.metrics, "calls peak_bytes_over_start live_bytes_change");
    if (build.mode === "normal") {
      for (const metric of Object.values(row.metrics))
        assert.equal(metric, null, "no fake normal counters");
    } else {
      integer(row.metrics.calls);
      integer(row.metrics.peak_bytes_over_start);
      assert(Number.isSafeInteger(row.metrics.live_bytes_change));
      assert(row.metrics.live_bytes_change <= row.metrics.peak_bytes_over_start);
    }
  }
  return value;
}
export function validatePrivate(raw, dir, build) {
  requireBuild(build);
  assert(build.layout);
  const metadata = validatePrivateLog(raw);
  keys(metadata, "schema observer pointer_bits layout requirements_fields cost_evidence");
  assert.equal(metadata.schema, 1);
  assert.equal(metadata.observer, "ordinary-markup-abi-private");
  assert.equal(metadata.pointer_bits, build.bits);
  assert.equal(metadata.cost_evidence, false);
  keys(metadata.layout, "requirements ranked indexed level");
  validateRequirementFields(metadata.requirements_fields, metadata.layout.requirements, build);
  publicLayout(
    { requirements: metadata.layout.requirements, ranked: metadata.layout.ranked },
    build,
  );
  for (const [name, fields] of [
    ["indexed", 5],
    ["level", 6],
  ]) {
    const value = metadata.layout[name];
    keys(value, "bytes align offsets");
    integer(value.bytes, 1);
    assert.equal(value.align, build.bits / 8);
    assert.equal(value.offsets.length, fields);
    assert.equal(new Set(value.offsets).size, fields);
    for (const offset of value.offsets) {
      integer(offset);
      assert(offset < value.bytes);
    }
  }
  assert.deepEqual(readdirSync(dir), ["private-query.json"]);
  const packet = JSON.parse(bytesAt(dir, "private-query.json"));
  keys(packet, "metadata cases");
  assert.deepEqual(packet.metadata, metadata);
  const plans = CASES.filter((row) => row.operation === "ordinary-view");
  assert.equal(packet.cases.length, plans.length);
  for (const [index, case_] of plans.entries()) {
    const row = packet.cases[index];
    keys(
      row,
      "case_id source parser_errors authored_repair index_admitted levels answers positive_elements",
    );
    assert.equal(row.case_id, case_.id);
    assert.equal(row.source, source(case_));
    integer(row.parser_errors);
    assert.equal(typeof row.authored_repair, "boolean");
    assert.equal(typeof row.index_admitted, "boolean");
    validateAnswers(row, row.source);
    if (case_.rows) integer(row.positive_elements, 1);
    if (case_.id === "index-template-error") integer(row.parser_errors, 1);
    if (case_.dom) assert.equal(row.authored_repair, true);
  }
  return {
    build_id: build.id,
    metadata,
    case_hashes: packet.cases.map((row) => ({
      case_id: row.case_id,
      sha256: hash(JSON.stringify(row)),
    })),
    file: receipt(path.join(dir, "private-query.json")),
    absolute_authority:
      "actual private types and complete original descent at every byte; cfg(test), no performance credit",
  };
}

// Pure lower-level controls may supply a bounded synthetic UTF8 source. The
// controller-facing private entry always fixes all8 sources from CASES above.
export function validateAnswers(row, fixture) {
  const bytes = Buffer.from(fixture);
  assert(Array.isArray(row.levels));
  const boundary = (at) => at === bytes.length || (bytes[at] & 0xc0) !== 0x80;
  for (const level of row.levels) {
    assert(Array.isArray(level) && level.length > 0);
    for (const child of level) {
      keys(child, "kind start");
      assert(
        [
          "element",
          "interpolation",
          "text",
          "comment",
          "cdata",
          "processing-instruction",
          "unexpected",
        ].includes(child.kind),
      );
      integer(child.start);
      assert(child.start <= bytes.length && boundary(child.start));
    }
  }
  assert.equal(row.answers.length, bytes.length + 2);
  let positives = 0;
  for (const [offset, answer] of row.answers.entries()) {
    keys(
      answer,
      "offset element reference_element siblings reference_siblings frozen reference_frozen",
    );
    assert.equal(answer.offset, offset);
    assert.deepEqual(answer.element, answer.reference_element);
    assert.deepEqual(answer.siblings, answer.reference_siblings);
    assert.equal(answer.frozen, answer.reference_frozen);
    assert.equal(typeof answer.frozen, "boolean");
    if (answer.element !== null) {
      integer(answer.element);
      assert(answer.element < bytes.length && boundary(answer.element));
      positives++;
    }
    if (answer.siblings !== null) {
      assert(Array.isArray(answer.siblings) && answer.siblings.length === 2);
      integer(answer.siblings[0]);
      assert(answer.siblings[0] < row.levels.length);
      assert.equal(typeof answer.siblings[1], "boolean");
    }
    if (offset >= bytes.length) {
      assert.equal(answer.element, null);
      assert.equal(answer.siblings, null);
      assert.equal(answer.frozen, false);
    }
  }
  assert.equal(row.positive_elements, positives);
  return positives;
}

export function validatePrivateLog(raw) {
  assert.equal(raw.row.status, 0);
  assert.equal(raw.row.error, null);
  assert.equal(raw.row.signal, null);
  integer(raw.row.child_pid, 1);
  assert.equal(raw.stderr, "");
  const lines = raw.stdout
    .split("\n")
    .map((row) => row.trim())
    .filter(Boolean);
  const opening = `test ${LAYOUT_TEST} ...`;
  assert.equal(lines.filter((row) => row === "running 1 test").length, 1);
  assert.equal(lines.filter((row) => row === opening || row === opening + " ok").length, 1);
  assert.equal(lines.filter((row) => row === "ok" || row === opening + " ok").length, 1);
  const results = lines.filter((row) => row.startsWith("test result:"));
  assert.equal(results.length, 1);
  assert.match(
    results[0],
    /^test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out; finished in \d+\.\d+s$/u,
  );
  assert.equal(lines.at(-1), results[0]);
  const records = lines.filter((row) => row.startsWith("{"));
  assert.equal(records.length, 1);
  assert(
    lines.every(
      (row) =>
        row === "running 1 test" ||
        row === opening ||
        row === opening + " ok" ||
        row === "ok" ||
        row === results[0] ||
        row === records[0],
    ),
  );
  return JSON.parse(records[0]);
}

export function validateRequirementFields(fields, requirements, build) {
  keys(fields, "names offsets defaults");
  const names = [
    "original_element_syntax",
    "original_jsx_template_phase",
    "original_listener_syntax",
    ...(build.role === "head" ? ["source_headers_only", "ordered_source_headers"] : []),
  ];
  assert.deepEqual(fields.names, names);
  assert.deepEqual(
    fields.defaults,
    names.map(() => false),
  );
  assert.equal(fields.offsets.length, names.length);
  assert.equal(new Set(fields.offsets).size, names.length);
  for (const offset of fields.offsets) {
    integer(offset);
    assert(offset < requirements.bytes);
  }
  assert.deepEqual(fields.offsets.slice(0, 3), requirements.offsets);
}
