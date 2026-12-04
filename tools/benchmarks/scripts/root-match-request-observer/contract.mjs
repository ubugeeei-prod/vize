import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

export const BASE = "ea036b317a5cc82caec22bfc930e3ededd15fd8a";
export const HEAD = "7dd0e8b7695e70ad7c8308c9e718dc68ac85106b";
export const BASE_TREE = "88b45e8a0ceb0494bb186709a17c0f397432d0ac";
export const HEAD_TREE = "9f07f2feded9c683d03f3fb526a7cbb143a44642";
export const ORIGINAL = "485c8b3846d2617ff2684d7db23214199ab102926c312c7e38c57a07862ad5a5";
export const WITNESS = "b94c57c77f4775ee1131841fb4b2a0d0d56160f4e7c769aacaa678c6cc512fdc";
export const EXAMPLE = "root_match_context_observer";
export const TRIPLE = "x86_64-unknown-linux-gnu";
export const PAIRS = 31;
export const VARIANTS = ["base-normal", "head-normal", "base-instrumented", "head-instrumented"];
export const OVERLAYS = [
  `crates/vize_maestro/examples/${EXAMPLE}.rs`,
  `crates/vize_maestro/examples/${EXAMPLE}/fixtures.rs`,
];
const specs = new WeakSet();
const builds = new WeakSet();
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function assertPhysicalFileDigest(file, expected) {
  assert(fs.lstatSync(file).isFile(), `expected physical regular file: ${file}`);
  assert.equal(sha(fs.readFileSync(file)), expected, `changed physical file: ${file}`);
}
export const integer = (n, min = 0) => {
  assert(Number.isSafeInteger(n) && n >= min);
  return n;
};
export function keys(value, expected) {
  assert(value && typeof value === "object" && !Array.isArray(value));
  assert.deepEqual(Object.keys(value).sort(), expected.split(" ").sort());
}
function freeze(value) {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
export function loadSpec(root) {
  const binding = JSON.parse(fs.readFileSync(path.join(root, "freeze.json")));
  assert.equal(binding.schema, 1);
  assert.deepEqual(
    [binding.base_sha, binding.base_tree, binding.head_sha, binding.head_tree],
    [BASE, BASE_TREE, HEAD, HEAD_TREE],
  );
  for (const [file, hash] of Object.entries(binding.files)) {
    assert(!path.isAbsolute(file) && !file.split("/").includes(".."));
    assert.equal(sha(fs.readFileSync(path.join(root, file))), hash, file);
  }
  const originalBytes = fs.readFileSync(path.join(root, "original-capture.json"));
  const witnessBytes = fs.readFileSync(path.join(root, "witness.json"));
  assert.equal(sha(originalBytes), ORIGINAL);
  assert.equal(sha(witnessBytes), WITNESS);
  const original = JSON.parse(originalBytes),
    witness = JSON.parse(witnessBytes);
  const mapping = JSON.parse(fs.readFileSync(path.join(root, "witness-mapping.json")));
  assert.equal(original.cases, 54);
  assert.equal(original.rows.length, 216);
  assert.equal(
    original.rows.reduce((n, r) => n + r.packets.length, 0),
    12564,
  );
  assert.equal(witness.sourceRevision, BASE);
  assert.equal(witness.originalCompletePacketSHA256, ORIGINAL);
  assert.equal(witness.rows.length, 108);
  assert.equal(mapping.mapping.length, 108);
  assert.equal(mapping.originalCompletePacketSHA256, ORIGINAL);
  assert.equal(mapping.witnessSha256, WITNESS);
  const expected = [],
    seen = new Set();
  for (const [index, row] of original.rows.entries()) {
    if (row.completion) continue;
    const source = row.packets[0].content;
    const offset = Math.max(Buffer.from(source).indexOf(Buffer.from("result")), 0);
    const packet = row.packets[offset];
    const condition = {
      case: row.case,
      enabled: row.enabled,
      source,
      offset,
      block_type: packet.block_type,
      has_virtual_docs: packet.has_virtual_docs,
    };
    assert.match(condition.case, /^[a-z0-9-]+$/u);
    assert.equal(typeof condition.enabled, "boolean");
    assert.equal(condition.has_virtual_docs, false);
    const id = `${condition.case}/${condition.enabled ? "enabled" : "disabled"}`;
    assert(!seen.has(id));
    seen.add(id);
    expected.push(condition);
    const record = mapping.mapping[expected.length - 1];
    assert.deepEqual(
      [record.case, record.enabled, record.originalCaptureRow, record.originalPacketIndex],
      [condition.case, condition.enabled, index, offset],
    );
    const sorted = Object.fromEntries(
      Object.keys(packet)
        .sort()
        .map((key) => [key, packet[key]]),
    );
    assert.equal(sha(Buffer.from(JSON.stringify(sorted))), record.packetCanonicalSha256);
  }
  assert.deepEqual(witness.rows, expected);
  const spec = freeze({ root, binding, original, conditions: expected });
  specs.add(spec);
  return spec;
}
export function assertSpec(spec) {
  assert(specs.has(spec), "frozen original input authority required");
}
export function parseOneJSON(stdout, stderr, status) {
  assert.equal(status, 0);
  assert.equal(stderr, "");
  assert.equal(typeof stdout, "string");
  assert(stdout.endsWith("\n"));
  const lines = stdout.slice(0, -1).split("\n");
  assert.equal(lines.length, 1);
  assert(lines[0].length > 0);
  return JSON.parse(lines[0]);
}
export function validateElf(bytes) {
  assert(Buffer.isBuffer(bytes) && bytes.length >= 64);
  assert.deepEqual([...bytes.subarray(0, 4)], [127, 69, 76, 70]);
  assert.equal(bytes[4], 2);
  assert.equal(bytes[5], 1);
  assert.equal(bytes[6], 1);
  assert([2, 3].includes(bytes.readUInt16LE(16)));
  assert.equal(bytes.readUInt16LE(18), 62);
  assert.equal(bytes.readUInt32LE(20), 1);
  assert.equal(bytes.readUInt16LE(52), 64);
  const offset = integer(Number(bytes.readBigUInt64LE(32)), 64);
  const size = bytes.readUInt16LE(54),
    count = bytes.readUInt16LE(56);
  assert.equal(size, 56);
  assert(count > 0 && offset + size * count <= bytes.length);
  let executable = false;
  for (let i = 0; i < count; i++) {
    const at = offset + i * size;
    if (bytes.readUInt32LE(at) !== 1) continue;
    const from = integer(Number(bytes.readBigUInt64LE(at + 8)));
    const length = integer(Number(bytes.readBigUInt64LE(at + 32)));
    const memory = integer(Number(bytes.readBigUInt64LE(at + 40)));
    assert(length <= memory && from + length <= bytes.length);
    executable ||= length > 0 && (bytes.readUInt32LE(at + 4) & 1) !== 0;
  }
  assert(executable);
  return { bytes: bytes.length, sha256: sha(bytes), bits: 64, machine: 62 };
}
export function validateBuild(spec, binding, cargoRows, rustcCommand, bytes) {
  assertSpec(spec);
  keys(
    binding,
    "id role flavor source_sha source_tree source_root target_root executable rustc_path",
  );
  assert(VARIANTS.includes(binding.id));
  assert.equal(binding.id, `${binding.role}-${binding.flavor}`);
  assert.equal(binding.source_sha, binding.role === "base" ? BASE : HEAD);
  assert.equal(binding.source_tree, binding.role === "base" ? BASE_TREE : HEAD_TREE);
  for (const key of ["source_root", "target_root", "executable", "rustc_path"]) {
    assert(path.isAbsolute(binding[key]));
    assert.equal(path.normalize(binding[key]), binding[key]);
  }
  assert(binding.executable.startsWith(`${binding.target_root}/${TRIPLE}/ci-opt/`));
  const terminal = cargoRows.filter((r) => r.reason === "build-finished");
  assert.equal(terminal.length, 1);
  assert.equal(terminal[0].success, true);
  assert.equal(cargoRows.at(-1), terminal[0]);
  const rows = cargoRows.filter(
    (r) => r.reason === "compiler-artifact" && r.target?.name === EXAMPLE && r.executable,
  );
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.equal(row.fresh, false);
  assert.equal(row.executable, binding.executable);
  assert.equal(row.manifest_path, `${binding.source_root}/crates/vize_maestro/Cargo.toml`);
  assert(row.package_id.startsWith(`path+file://${binding.source_root}/crates/vize_maestro#`));
  assert.equal(row.target.src_path, `${binding.source_root}/${OVERLAYS[0]}`);
  assert.deepEqual(row.target.kind, ["example"]);
  assert.deepEqual(row.target.crate_types, ["bin"]);
  assert.equal(row.profile.opt_level, "3");
  assert.equal(row.profile.test, false);
  assert.equal(row.profile.debuginfo, 0);
  assert.equal(row.profile.debug_assertions, false);
  assert.equal(row.profile.overflow_checks, false);
  assert.deepEqual([...row.features].sort(), ["default", "glyph", "native", "retained-program"]);
  assert.match(binding.rustc_path, /\/1\.100\.0[^/]*\/bin\/rustc$/u);
  assert(rustcCommand.includes(binding.rustc_path));
  assert.match(rustcCommand, /--crate-name root_match_context_observer\s/u);
  assert.match(rustcCommand, /--target x86_64-unknown-linux-gnu(?:\s|$)/u);
  const codegen = [...rustcCommand.matchAll(/(?:^|\s)-C\s*([a-z-]+)=([^\s`'"]+)/gu)];
  for (const [key, expected] of [
    ["opt-level", "3"],
    ["lto", "thin"],
    ["codegen-units", "16"],
  ])
    assert.deepEqual(
      codegen.filter((m) => m[1] === key).map((m) => m[2]),
      [expected],
    );
  assert(!codegen.some((m) => ["target-cpu", "target-feature"].includes(m[1])));
  for (const [key, expected] of [
    ["panic", "unwind"],
    ["debug-assertions", "no"],
    ["overflow-checks", "no"],
  ])
    for (const flag of codegen.filter((m) => m[1] === key)) assert.equal(flag[2], expected);
  assert(!/(?:^|\s)--cfg=/u.test(rustcCommand));
  const cfg = [...rustcCommand.matchAll(/(?:^|\s)--cfg\s+(['"]?)([^\s`]+?)\1(?=\s|`|$)/gu)].map(
    (m) => m[2],
  );
  const instrumented = cfg.filter((s) => s === "root_match_context_instrumented");
  assert.equal(instrumented.length, binding.flavor === "instrumented" ? 1 : 0);
  assert(cfg.every((s) => s.startsWith("feature=") || s === "root_match_context_instrumented"));
  assert.deepEqual(
    cfg
      .filter((s) => s.startsWith("feature="))
      .map((s) => {
        const found = /^feature="([^"]+)"$/u.exec(s);
        assert(found);
        return found[1];
      })
      .sort(),
    [...row.features].sort(),
  );
  const identity = validateElf(bytes);
  const result = freeze({
    ...binding,
    ...identity,
    features: row.features,
    rustc_command: rustcCommand,
  });
  builds.add(result);
  return result;
}
export function assertBuild(build) {
  assert(builds.has(build), "actual Cargo/rustc/ELF binding required");
}
export function validateBuildSet(variants) {
  assert.equal(variants.length, 4);
  assert.deepEqual(
    variants.map((b) => b.id),
    VARIANTS,
  );
  const targets = new Set(),
    executables = new Set();
  for (const build of variants) {
    assertBuild(build);
    assert(!targets.has(build.target_root));
    targets.add(build.target_root);
    assert(!executables.has(build.executable));
    executables.add(build.executable);
  }
  assert.notEqual(variants[0].source_root, variants[1].source_root);
  for (const [a, b] of [
    [variants[0], variants[2]],
    [variants[1], variants[3]],
  ])
    for (const key of ["source_sha", "source_tree", "source_root"]) assert.equal(a[key], b[key]);
}
export function validateCapture(value, spec, project) {
  assertSpec(spec);
  // Compare every field and packet independently so a refused multi-megabyte
  // capture reports the actual discrepancy without materializing a huge diff.
  keys(value, "schema observer cases rows");
  for (const field of ["schema", "observer", "cases"])
    assert.equal(value[field], spec.original[field], field);
  assert(Array.isArray(value.rows));
  assert.equal(value.rows.length, spec.original.rows.length);
  for (const [index, expected] of spec.original.rows.entries()) {
    const actual = value.rows[index];
    keys(actual, "case enabled completion packets");
    for (const field of ["case", "enabled", "completion"])
      assert.equal(actual[field], expected[field], `row ${index} ${field}`);
    assert(Array.isArray(actual.packets));
    assert.equal(actual.packets.length, expected.packets.length, `row ${index} packet count`);
    const uri = pathToFileURL(path.join(project, `${expected.case}.vue`)).href;
    for (const [offset, packet] of expected.packets.entries())
      assert.deepEqual(actual.packets[offset], { ...packet, uri }, `row ${index} packet ${offset}`);
  }
}
export function validateObservation(value, build, condition, project) {
  assertBuild(build);
  keys(
    value,
    "schema observer command case enabled allocator instrumented cold_ns warm_ns cold_allocations warm_allocations warm_iterations expected",
  );
  assert.equal(value.schema, 1);
  assert.equal(value.observer, "root-match-context");
  assert.equal(value.command, "measure");
  assert.equal(value.case, condition.case);
  assert.equal(value.enabled, condition.enabled);
  assert.equal(value.warm_iterations, 512);
  const counting = build.flavor === "instrumented";
  assert.equal(value.instrumented, counting);
  assert.equal(value.allocator, counting ? "counting-system" : "system");
  assert.deepEqual(value.expected, {
    offset: condition.offset,
    uri: pathToFileURL(path.join(project, `${condition.case}.vue`)).href,
    content: condition.source,
    block_type: condition.block_type,
    has_virtual_docs: false,
  });
  for (const phase of ["cold", "warm"]) {
    const metrics = value[`${phase}_allocations`];
    keys(metrics, "calls peak_bytes_over_start live_bytes_change");
    if (counting) {
      assert.equal(value[`${phase}_ns`], null);
      integer(metrics.calls);
      integer(metrics.peak_bytes_over_start);
      assert(Number.isSafeInteger(metrics.live_bytes_change));
      assert(metrics.live_bytes_change <= metrics.peak_bytes_over_start);
    } else {
      integer(value[`${phase}_ns`], 1);
      for (const metric of Object.values(metrics)) assert.equal(metric, null);
    }
  }
  return value;
}
export function validateSchedule(rows, spec, variants, project, flavor) {
  assertSpec(spec);
  validateBuildSet(variants);
  assert(["normal", "instrumented"].includes(flavor));
  const pairs = flavor === "normal" ? PAIRS : 1;
  assert.equal(rows.length, 108 * pairs);
  let index = 0,
    previousCommand = 0;
  for (const [conditionIndex, condition] of spec.conditions.entries())
    for (let pair = 0; pair < pairs; pair++) {
      const row = rows[index++];
      keys(row, "condition_index pair first base head");
      assert.equal(row.condition_index, conditionIndex);
      assert.equal(row.pair, pair);
      assert.equal(row.first, pair % 2 ? "head" : "base");
      for (const role of ["base", "head"]) {
        const build = variants.find((b) => b.id === `${role}-${flavor}`);
        const observed = row[role];
        keys(observed, "variant_id source_sha executable_sha256 observation command_id");
        assert.equal(observed.variant_id, build.id);
        assert.equal(observed.source_sha, build.source_sha);
        assert.equal(observed.executable_sha256, build.sha256);
        integer(observed.command_id, 1);
        validateObservation(observed.observation, build, condition, project);
      }
      const second = row.first === "base" ? "head" : "base";
      assert(row[row.first].command_id > previousCommand);
      assert(row[second].command_id > row[row.first].command_id);
      previousCommand = row[second].command_id;
    }
  const ids = rows.flatMap((r) => [r.base.command_id, r.head.command_id]);
  assert.equal(new Set(ids).size, ids.length);
}
export function validateCompleteDataset(normal, instrumented, spec, variants, project) {
  validateSchedule(normal, spec, variants, project, "normal");
  validateSchedule(instrumented, spec, variants, project, "instrumented");
  const ids = [...normal, ...instrumented].flatMap((r) => [r.base.command_id, r.head.command_id]);
  assert.equal(ids.length, 6912);
  assert.equal(new Set(ids).size, ids.length);
}
export function assertRustControl(stdout, count, name) {
  const starts = [...stdout.matchAll(/^running (\d+) tests?$/gmu)];
  assert.equal(starts.length, 1);
  assert.equal(Number(starts[0][1]), count);
  const summaries = [
    ...stdout.matchAll(
      /^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; \d+ filtered out;/gmu,
    ),
  ];
  assert.equal(summaries.length, 1);
  assert.deepEqual(summaries[0].slice(1).map(Number), [count, 0, 0, 0]);
  assert.match(stdout, new RegExp(`^test ${name} \\.\\.\\. ok$`, "mu"));
  assert.equal([...stdout.matchAll(/^test [^\n]+ \.\.\. ok$/gmu)].length, count);
}
