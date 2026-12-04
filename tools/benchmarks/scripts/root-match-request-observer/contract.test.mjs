import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import {
  BASE,
  HEAD,
  BASE_TREE,
  HEAD_TREE,
  EXAMPLE,
  TRIPLE,
  VARIANTS,
  OVERLAYS,
  loadSpec,
  parseOneJSON,
  validateElf,
  validateBuild,
  validateBuildSet,
  validateCapture,
  validateObservation,
  validateSchedule,
  validateCompleteDataset,
  assertRustControl,
} from "./contract.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
const spec = loadSpec(root),
  project = "/observation/project";
const copy = (x) => structuredClone(x);
function elf() {
  const b = Buffer.alloc(256);
  b.set([127, 69, 76, 70, 2, 1, 1]);
  b.writeUInt16LE(3, 16);
  b.writeUInt16LE(62, 18);
  b.writeUInt32LE(1, 20);
  b.writeBigUInt64LE(64n, 32);
  b.writeUInt16LE(64, 52);
  b.writeUInt16LE(56, 54);
  b.writeUInt16LE(1, 56);
  b.writeUInt32LE(1, 64);
  b.writeUInt32LE(5, 68);
  b.writeBigUInt64LE(0n, 72);
  b.writeBigUInt64LE(256n, 96);
  b.writeBigUInt64LE(256n, 104);
  return b;
}
function fixture(id) {
  const [role, flavor] = id.split("-"),
    source = `/source/${role}`,
    target = `/targets/${id}`;
  const features = ["default", "glyph", "native", "retained-program"];
  const binding = {
    id,
    role,
    flavor,
    source_sha: role === "base" ? BASE : HEAD,
    source_tree: role === "base" ? BASE_TREE : HEAD_TREE,
    source_root: source,
    target_root: target,
    executable: `${target}/${TRIPLE}/ci-opt/examples/${EXAMPLE}`,
    rustc_path: "/toolchains/1.100.0-x86_64-unknown-linux-gnu/bin/rustc",
  };
  const artifact = {
    reason: "compiler-artifact",
    fresh: false,
    executable: binding.executable,
    manifest_path: `${source}/crates/vize_maestro/Cargo.toml`,
    package_id: `path+file://${source}/crates/vize_maestro#0.474.0`,
    target: {
      name: EXAMPLE,
      kind: ["example"],
      crate_types: ["bin"],
      src_path: `${source}/${OVERLAYS[0]}`,
    },
    features,
    profile: {
      opt_level: "3",
      test: false,
      debuginfo: 0,
      debug_assertions: false,
      overflow_checks: false,
    },
  };
  const command = `Running \`${binding.rustc_path} --crate-name ${EXAMPLE} --target ${TRIPLE} -C opt-level=3 -C lto=thin -C codegen-units=16 ${features.map((f) => `--cfg 'feature="${f}"'`).join(" ")} --check-cfg 'cfg(root_match_context_instrumented)'${flavor === "instrumented" ? " --cfg root_match_context_instrumented" : ""}\``;
  return {
    binding,
    cargo: [artifact, { reason: "build-finished", success: true }],
    command,
    bytes: elf(),
  };
}
function build(f) {
  return validateBuild(spec, f.binding, f.cargo, f.command, f.bytes);
}
const variants = VARIANTS.map((id) => build(fixture(id)));

test("importing the driver and an unapproved entry cannot build or measure", async () => {
  const { main } = await import("./controller.mjs");
  await assert.rejects(main(), /only an explicitly reviewed --actions run may build or measure/u);
});

function observation(variant, condition) {
  const instrumented = variant.flavor === "instrumented";
  const metrics = instrumented
    ? { calls: 10, peak_bytes_over_start: 128, live_bytes_change: 0 }
    : { calls: null, peak_bytes_over_start: null, live_bytes_change: null };
  return {
    schema: 1,
    observer: "root-match-context",
    command: "measure",
    case: condition.case,
    enabled: condition.enabled,
    allocator: instrumented ? "counting-system" : "system",
    instrumented,
    cold_ns: instrumented ? null : 1000,
    warm_ns: instrumented ? null : 512000,
    cold_allocations: copy(metrics),
    warm_allocations: copy(metrics),
    warm_iterations: 512,
    expected: {
      offset: condition.offset,
      uri: pathToFileURL(path.join(project, `${condition.case}.vue`)).href,
      content: condition.source,
      block_type: condition.block_type,
      has_virtual_docs: false,
    },
  };
}
function schedule(flavor, start = 1) {
  const result = [];
  let ordinal = start;
  for (const [index, condition] of spec.conditions.entries())
    for (let pair = 0; pair < (flavor === "normal" ? 31 : 1); pair++) {
      const first = pair % 2 ? "head" : "base",
        row = { condition_index: index, pair, first };
      for (const role of [first, first === "base" ? "head" : "base"]) {
        const b = variants.find((v) => v.id === `${role}-${flavor}`);
        row[role] = {
          variant_id: b.id,
          source_sha: b.source_sha,
          executable_sha256: b.sha256,
          observation: observation(b, condition),
          command_id: ordinal++,
        };
      }
      result.push(row);
    }
  return result;
}

test("all108 OFF/ON conditions and offsets derive only from immutable original12564 packets", () => {
  assert.equal(spec.conditions.length, 108);
  assert.equal(spec.conditions.filter((c) => c.enabled).length, 54);
  assert.equal(spec.conditions.filter((c) => !c.enabled).length, 54);
  const original = spec.conditions.find((c) => c.case === "original" && c.enabled);
  assert.equal(original.offset, 19);
  assert.equal(original.block_type, "Some(Template)");
  assert.equal(spec.conditions.find((c) => c.case === "original" && !c.enabled).block_type, "None");
  assert(Object.isFrozen(spec.conditions));
  assert(Object.isFrozen(original));
  assert.throws(() => validateSchedule([], copy(spec), variants, project, "normal"));
});

test("whole original classification packets permit only the declared project-root URI substitution", () => {
  const actual = copy(spec.original);
  for (const row of actual.rows)
    for (const packet of row.packets)
      packet.uri = pathToFileURL(path.join(project, `${row.case}.vue`)).href;
  validateCapture(actual, spec, project);
  for (const mutate of [
    (d) => (d.schema = 2),
    (d) => (d.observer = "other"),
    (d) => (d.cases = 53),
    (d) => (d.extra = true),
    (d) => d.rows.pop(),
    (d) => d.rows.reverse(),
    (d) => d.rows[0].packets.pop(),
    (d) => (d.rows[0].enabled = !d.rows[0].enabled),
    (d) => (d.rows[0].completion = !d.rows[0].completion),
    (d) => (d.rows[0].extra = true),
    (d) => (d.rows[0].packets[0].offset = 1),
    (d) => (d.rows[0].packets[0].extra = true),
    (d) => (d.rows[0].packets[0].block_type = "Some(Template)"),
    (d) => (d.rows[0].packets[0].content += " "),
    (d) => (d.rows[0].packets[0].uri = "file:///elsewhere/ordinary.vue"),
    (d) => (d.rows[0].packets[0].has_virtual_docs = true),
  ]) {
    const changed = copy(actual);
    mutate(changed);
    assert.throws(() => validateCapture(changed, spec, project));
  }
});

test("one successful native JSON line, empty stderr and successful exit are mandatory", () => {
  assert.deepEqual(parseOneJSON('{"x":1}\n', "", 0), { x: 1 });
  for (const [stdout, stderr, status] of [
    ["{}\n{}\n", "", 0],
    ["{}", "", 0],
    ["{}\n", "noise", 0],
    ["{}\n", "", 2],
    ["\n", "", 0],
  ])
    assert.throws(() => parseOneJSON(stdout, stderr, status));
});

test("ELF class, machine, executable load extent and complete headers refuse relabelled binaries", () => {
  assert.equal(validateElf(elf()).bits, 64);
  for (const mutate of [
    (b) => (b[4] = 1),
    (b) => b.writeUInt16LE(183, 18),
    (b) => b.writeUInt32LE(4, 68),
    (b) => b.writeBigUInt64LE(1024n, 96),
    (b) => b.writeUInt16LE(0, 56),
  ]) {
    const b = elf();
    mutate(b);
    assert.throws(() => validateElf(b));
  }
  assert.throws(() => validateElf(elf().subarray(0, 63)));
});

test("fresh physical Cargo source/target/profile/feature receipts bind the actual final ELF", () => {
  validateBuildSet(variants);
  for (const mutate of [
    (f) => (f.cargo[0].fresh = true),
    (f) => (f.cargo[0].manifest_path = "/other/Cargo.toml"),
    (f) => (f.cargo[0].package_id = "registry+elsewhere#vize_maestro@0.474.0"),
    (f) => (f.cargo[0].executable = "/other/exe"),
    (f) => (f.cargo[0].target.src_path = "/other/example.rs"),
    (f) => (f.cargo[0].profile.opt_level = "0"),
    (f) => (f.cargo[0].profile.test = true),
    (f) => f.cargo[0].features.push("legacy"),
    (f) => f.cargo.push({ reason: "build-finished", success: true }),
    (f) => (f.binding.source_sha = HEAD),
  ]) {
    const changed = fixture("base-normal");
    mutate(changed);
    assert.throws(() => build(changed));
  }
});

test("actual rustc thin16, precise features and example-only allocator cfg cannot be substituted", () => {
  for (const mutate of [
    (f) => (f.command = f.command.replace("lto=thin", "lto=fat")),
    (f) => (f.command = f.command.replace("codegen-units=16", "codegen-units=1")),
    (f) => (f.command = f.command.replace("opt-level=3", "opt-level=0")),
    (f) => (f.command += " -C target-cpu=native"),
    (f) => (f.command += " -C panic=abort"),
    (f) => (f.command += " --cfg root_match_context_instrumented"),
    (f) => (f.command += " --cfg=unknown"),
    (f) => (f.command = f.command.replace("--cfg 'feature=\"native\"'", "")),
    (f) => (f.command += " --cfg 'feature=\"legacy\"'"),
    (f) => (f.command = f.command.replace("1.100.0", "1.99.0")),
  ]) {
    const changed = fixture("base-normal");
    mutate(changed);
    assert.throws(() => build(changed));
  }
  const missing = fixture("head-instrumented");
  missing.command = missing.command.replace(" --cfg root_match_context_instrumented", "");
  assert.throws(() => build(missing));
});

test("four variants require separate actual source/flavor targets and executables", () => {
  assert.throws(() => validateBuildSet(variants.slice(1)));
  assert.throws(() => validateBuildSet([variants[1], variants[0], ...variants.slice(2)]));
  assert.throws(() => validateBuildSet([variants[0], variants[0], ...variants.slice(2)]));
  assert.throws(() => validateObservation({}, copy(variants[0]), spec.conditions[0], project));
});

test("normal null counters and actual instrumented metrics remain distinct, with frozen original packet checks", () => {
  for (const b of variants)
    validateObservation(observation(b, spec.conditions[0]), b, spec.conditions[0], project);
  for (const mutate of [
    (v) => (v.warm_iterations = 1),
    (v) => (v.cold_ns = 0),
    (v) => (v.enabled = !v.enabled),
    (v) => (v.expected.block_type = "changed"),
    (v) => (v.expected.content += "x"),
    (v) => (v.cold_allocations.calls = 0),
    (v) => (v.expected.private = "invented"),
  ]) {
    const v = observation(variants[0], spec.conditions[0]);
    mutate(v);
    assert.throws(() => validateObservation(v, variants[0], spec.conditions[0], project));
  }
  const counted = observation(variants[2], spec.conditions[0]);
  counted.cold_ns = 1;
  assert.throws(() => validateObservation(counted, variants[2], spec.conditions[0], project));
});

test("all3348 normal pairs,108 instrumented pairs and6912 processes are required exactly once", () => {
  const normal = schedule("normal"),
    counted = schedule("instrumented", 6697);
  assert.equal(normal.length, 3348);
  assert.equal(counted.length, 108);
  validateCompleteDataset(normal, counted, spec, variants, project);
  for (const mutate of [
    (d) => d.pop(),
    (d) => d.reverse(),
    (d) => d.splice(2, 1, copy(d[1])),
    (d) => (d[0].first = "head"),
    (d) => (d[0].condition_index = 1),
    (d) => (d[0].head.source_sha = BASE),
    (d) => (d[0].head.executable_sha256 = "f".repeat(64)),
    (d) => (d[0].head.command_id = d[0].base.command_id),
    (d) => (d[0].head.observation.enabled = !d[0].head.observation.enabled),
  ]) {
    const d = copy(normal);
    mutate(d);
    assert.throws(() => validateSchedule(d, spec, variants, project, "normal"));
  }
  assert.throws(() =>
    validateCompleteDataset(normal, schedule("instrumented"), spec, variants, project),
  );
});

test("actual execution order must match declared alternating pair order", () => {
  const rows = schedule("normal");
  [rows[0].base.command_id, rows[0].head.command_id] = [
    rows[0].head.command_id,
    rows[0].base.command_id,
  ];
  assert.throws(() => validateSchedule(rows, spec, variants, project, "normal"));
});

test("native source controls reject zero matched tests, ignored cases and missing actual case rows", () => {
  const good =
    "running 1 test\ntest original_offset ... ok\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 2034 filtered out;\n";
  assertRustControl(good, 1, "original_offset");
  for (const output of [
    good.replace("1 passed", "0 passed"),
    good.replace("0 ignored", "1 ignored"),
    good.replace("running 1 test", "running 0 tests"),
    good.replace("original_offset", "other"),
    good + good,
  ])
    assert.throws(() => assertRustControl(output, 1, "original_offset"));
});

test("driver input files are frozen against source, witness, overlay and original packet drift", () => {
  const freeze = JSON.parse(fs.readFileSync(path.join(root, "freeze.json")));
  assert.equal(freeze.head_sha, HEAD);
  assert.equal(freeze.base_sha, BASE);
  assert.equal(Object.keys(freeze.files).length, 6);
  assert.equal(
    spec.original.rows.reduce((n, r) => n + r.packets.length, 0),
    12564,
  );
});
