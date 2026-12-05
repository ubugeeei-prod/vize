import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { retainInputs } from "./controller.mjs";
import {
  BASE,
  HEAD,
  BASE_TREE,
  HEAD_TREE,
  EXAMPLE,
  OVERLAY,
  TRIPLE,
  GUARDS,
  loadSpec,
  optimizedProfile,
  validateBuild,
  validateBuildSet,
  validateCapture,
  freezeGuardWitness,
  witnessBytes,
  compareCapture,
  validateObservation,
  verifySchedule,
} from "./contract.mjs";
const here = path.dirname(fileURLToPath(import.meta.url));
const spec = loadSpec(here);
const clone = (value) => structuredClone(value);
function elf() {
  const value = Buffer.alloc(128);
  value.set([127, 69, 76, 70, 2, 1, 1]);
  value.writeUInt16LE(2, 16);
  value.writeUInt16LE(62, 18);
  value.writeUInt32LE(1, 20);
  value.writeBigUInt64LE(64n, 32);
  value.writeUInt16LE(64, 52);
  value.writeUInt16LE(56, 54);
  value.writeUInt16LE(1, 56);
  value.writeUInt32LE(1, 64);
  value.writeUInt32LE(5, 68);
  value.writeBigUInt64LE(128n, 96);
  value.writeBigUInt64LE(128n, 104);
  return value;
}
function fixture(role = "base", flavor = "normal") {
  const source_root = `/synthetic/${role}`,
    target_root = `/synthetic/targets/${role}-${flavor}`;
  const binding = {
    id: `${role}-${flavor}`,
    role,
    flavor,
    source_sha: role === "base" ? BASE : HEAD,
    source_tree: role === "base" ? BASE_TREE : HEAD_TREE,
    source_root,
    target_root,
    executable: `${target_root}/${TRIPLE}/ci-opt/examples/${EXAMPLE}`,
    retained: `/synthetic/retained/${role}-${flavor}.elf`,
    rustc_path: "/tools/1.100.0-x86_64-unknown-linux-gnu/bin/rustc",
  };
  const artifact = {
    reason: "compiler-artifact",
    package_id: `path+file://${source_root}/crates/vize_canon#0.1.0`,
    manifest_path: `${source_root}/crates/vize_canon/Cargo.toml`,
    target: {
      name: EXAMPLE,
      src_path: `${source_root}/${OVERLAY}`,
      kind: ["example"],
      crate_types: ["bin"],
    },
    features: ["default", "native"],
    fresh: false,
    profile: {
      opt_level: "3",
      debuginfo: 0,
      debug_assertions: false,
      overflow_checks: false,
      test: false,
    },
    executable: binding.executable,
  };
  const rows = [
    {
      reason: "compiler-artifact",
      target: { name: "davinci_harness" },
      features: flavor === "instrumented" ? ["instruction-counts"] : [],
    },
    artifact,
    { reason: "build-finished", success: true },
  ];
  const command =
    "Running `" +
    binding.rustc_path +
    ` --crate-name ${EXAMPLE} --target ${TRIPLE} -C opt-level=3 -C lto=thin -C codegen-units=16 --cfg 'feature="default"' --cfg 'feature="native"'` +
    (flavor === "instrumented" ? " --cfg canon_assembly_instrumented" : "") +
    "`";
  return { binding, rows, command, bytes: elf() };
}
const approve = (f) => validateBuild(spec, f.binding, f.rows, f.command, f.bytes);
function capture(guard = "vue") {
  return Buffer.from(
    JSON.stringify({
      schema: "vize.canon.assembly-cost-public-capture",
      version: 1,
      guard,
      rows: spec.original.rows.map((row) => ({
        id: row.id,
        originalInput: row.originalInput,
        publicDiagnosticPacket: row.publicDiagnosticPacket,
      })),
    }) + "\n",
  );
}
const base = approve(fixture()),
  head = approve(fixture("head")),
  counted = approve(fixture("base", "instrumented"));
test("synthetic build fixtures cover both roles/flavors and every fixed condition without claiming physical native evidence", () => {
  validateBuildSet([base, head, counted, approve(fixture("head", "instrumented"))]);
  assert.equal(spec.conditions.length, 324);
  assert.equal(324 * 31 * 2, 20088);
  assert.equal(324 * 2 * 3 * 2, 3888);
});
test("actual quoted optimized profile refuses original append/attached/long/underscore contradictions", () => {
  const f = fixture();
  optimizedProfile(f.command, f.binding.rustc_path);
  for (const flag of [
    "-C opt-level=0",
    "-Copt-level=0",
    "--codegen=opt_level=0",
    "-C lto=off",
    "-Ccodegen_units=1",
    "-Cdebug_assertions=on",
    "-Coverflow-checks=on",
    "-Cdebuginfo=2",
    "-Cpanic=abort",
    "-Ctarget-cpu=native",
    "-O",
    "-g",
  ])
    assert.throws(() =>
      optimizedProfile(f.command.slice(0, -1) + " " + flag + "`", f.binding.rustc_path),
    );
  assert.throws(() => optimizedProfile(f.command + " -C opt-level=0", f.binding.rustc_path));
});
test("wrappers and counterfeit actual compiler tokens cannot qualify an ordinary optimized build", () => {
  const f = fixture();
  for (const prefix of ["sccache ", "timeout 10 ", "env "])
    assert.throws(() =>
      optimizedProfile(f.command.replace("Running `", "Running `" + prefix), f.binding.rustc_path),
    );
  assert.throws(() =>
    optimizedProfile(f.command.replace(f.binding.rustc_path, "/other/rustc"), f.binding.rustc_path),
  );
});
test("source/feature/profile/root artifact/refreshed-target substitutions all refuse", () => {
  const f = fixture();
  const edits = [
    (x) => (x.binding.source_sha = HEAD),
    (x) => (x.binding.source_tree = HEAD_TREE),
    (x) => (x.rows[1].fresh = true),
    (x) => x.rows[1].features.push("profiling"),
    (x) => (x.rows[1].profile.opt_level = "0"),
    (x) => (x.rows[1].profile.debug_assertions = true),
    (x) => (x.rows[1].target.src_path = "/other/example.rs"),
    (x) => (x.rows[1].manifest_path = "/other/Cargo.toml"),
    (x) => (x.rows[1].package_id = "path+file:///other#0.1"),
    (x) => (x.rows[0].features = ["instruction-counts"]),
    (x) => (x.rows.at(-1).success = false),
    (x) => x.rows.push({ reason: "other" }),
  ];
  for (const edit of edits) {
    const x = clone(f);
    x.bytes = Buffer.from(f.bytes);
    edit(x);
    assert.throws(() => approve(x));
  }
});
test("every public field/payload/origin/order and original input is checked, never a partial fixture", () => {
  const bytes = capture();
  validateCapture(spec, "vue", bytes);
  const value = JSON.parse(bytes),
    index = value.rows.findIndex(
      (r) =>
        r.publicDiagnosticPacket.length >= 2 &&
        Object.hasOwn(r.publicDiagnosticPacket[0].origin, "payload"),
    );
  assert(index >= 0, "meaningful distinct full-field/order mutation target required");
  for (const edit of [
    (v) => delete v.rows[index].publicDiagnosticPacket[0].message,
    (v) => delete v.rows[index].publicDiagnosticPacket[0].origin.payload,
    (v) => v.rows[index].publicDiagnosticPacket[0].start++,
    (v) => v.rows[index].publicDiagnosticPacket.reverse(),
    (v) => (v.rows[0].originalInput.source += " "),
    (v) => v.rows.reverse(),
    (v) => v.rows.pop(),
  ]) {
    const x = clone(value);
    edit(x);
    assert.throws(() => validateCapture(spec, "vue", Buffer.from(JSON.stringify(x) + "\n")));
  }
});
test("framing, invalid UTF8, missing/extra fields and absent guard cannot be normalized away", () => {
  const bytes = capture();
  for (const value of [
    Buffer.concat([Buffer.from(" "), bytes]),
    Buffer.concat([bytes, Buffer.from("\n")]),
    bytes.subarray(0, -1),
    Buffer.from([255]),
  ])
    assert.throws(() => validateCapture(spec, "vue", value));
  const value = JSON.parse(bytes);
  value.extra = true;
  assert.throws(() => validateCapture(spec, "vue", Buffer.from(JSON.stringify(value) + "\n")));
  assert.throws(() => validateCapture(spec, "missing", bytes));
});
test("only the authenticated base normal build creates guard witness; head/counting/plain copies refuse", () => {
  const bytes = capture();
  freezeGuardWitness(spec, base, "vue", bytes, bytes);
  for (const build of [head, counted, { ...base }])
    assert.throws(() => freezeGuardWitness(spec, build, "vue", bytes, bytes));
  assert.throws(() => freezeGuardWitness({ ...spec }, base, "vue", bytes, bytes));
});
test("independent old guard witness stays branded and complete after returned byte mutation", () => {
  // Script contents here are synthetic shape controls, not an observed script oracle.
  const bytes = capture("script-guard-disabled"),
    token = freezeGuardWitness(spec, base, "script-guard-disabled", bytes, bytes);
  const owned = witnessBytes(token),
    before = Buffer.from(owned);
  owned.fill(0);
  assert(witnessBytes(token).equals(before));
  compareCapture(spec, head, token, bytes);
  assert.throws(() => witnessBytes({ ...token }));
  assert.throws(() => compareCapture(spec, head, { ...token }, bytes));
  const changed = JSON.parse(bytes);
  changed.rows[0].publicDiagnosticPacket = [];
  const target = changed.rows.find((r) => r.publicDiagnosticPacket.length);
  target.publicDiagnosticPacket[0].message += "changed";
  assert.throws(() =>
    compareCapture(spec, head, token, Buffer.from(JSON.stringify(changed) + "\n")),
  );
});
test("zero heap counters remain valid on controls while metric/allocator/cold-warm substitutions refuse", () => {
  const bytes = capture(),
    token = freezeGuardWitness(spec, base, "vue", bytes, bytes),
    condition = spec.conditions[0];
  const value = {
    schema: "vize.canon.assembly-cost-observation",
    version: 1,
    index: condition.index,
    id: condition.id,
    guard: condition.guard,
    mode: "alloc",
    warm: false,
    warmups: 0,
    apiCallsInWindow: 1,
    allocator: "counting-mimalloc",
    elapsedNs: null,
    allocation: { calls: 0, peakBytesOverStart: 0, liveBytesChange: -1 },
    originalInput: spec.input.cases[0],
    publicDiagnosticPacket: spec.original.rows[0].publicDiagnosticPacket,
  };
  const encode = (v) => Buffer.from(JSON.stringify(v) + "\n");
  validateObservation(spec, counted, token, condition, "alloc", encode(value));
  for (const edit of [
    (v) => (v.allocator = "mimalloc"),
    (v) => (v.elapsedNs = 1),
    (v) => (v.warm = true),
    (v) => (v.warmups = 16),
    (v) => (v.apiCallsInWindow = 0),
    (v) => (v.allocation.liveBytesChange = 1),
    (v) => (v.allocation.calls = -1),
    (v) => (v.originalInput.source += " "),
    (v) => delete v.publicDiagnosticPacket,
  ]) {
    const x = clone(value);
    edit(x);
    assert.throws(() => validateObservation(spec, counted, token, condition, "alloc", encode(x)));
  }
});
test("exact complete alternating schedule rejects missing/duplicate/reordered/filtered process cells", () => {
  let id = 0;
  const rows = spec.conditions.flatMap((condition, condition_index) =>
    Array.from({ length: 3 }, (_, repetition) => {
      const first = repetition % 2 ? "head" : "base",
        row = { condition_index, condition, repetition, mode: "ir", first };
      for (const role of [first, first === "base" ? "head" : "base"])
        row[role] = { role, command_id: ++id };
      return row;
    }),
  );
  verifySchedule(rows, spec, "ir");
  for (const edit of [
    (x) => x.pop(),
    (x) => x.push(x[0]),
    (x) => x.reverse(),
    (x) => (x[0].first = "head"),
    (x) => (x[1].base.command_id = x[0].base.command_id),
  ]) {
    const x = clone(rows);
    edit(x);
    assert.throws(() => verifySchedule(x, spec, "ir"));
  }
});
test("actual input retention keeps package and registered workflow separately and refuses stale or changed copies", (t) => {
  const control = fs.mkdtempSync(
      path.join(
        process.env.CANON_COST_CONTROL_OUT ?? process.env.TMPDIR ?? "/tmp",
        "canon-retain-",
      ),
    ),
    workflow = path.resolve(here, "../../../../.github/workflows/shipped-profile-measure.yml"),
    out = path.join(control, "positive");
  const fresh = (directory) => fs.mkdirSync(path.join(directory, "inputs"), { recursive: true });
  fresh(out);
  const receipts = retainInputs(here, workflow, out);
  for (const entry of fs.readdirSync(here))
    assert(
      fs
        .readFileSync(path.join(out, "inputs", entry))
        .equals(fs.readFileSync(path.join(here, entry))),
    );
  assert(
    fs
      .readFileSync(path.join(out, "inputs", "registered-workflow.yml"))
      .equals(fs.readFileSync(workflow)),
  );
  assert.equal(receipts.size, (fs.readdirSync(here).length + 1) * 2);
  assert.throws(() => retainInputs(here, workflow, out), { code: "EEXIST" });
  const conflict = path.join(control, "conflict");
  fresh(conflict);
  fs.writeFileSync(path.join(conflict, "inputs", "registered-workflow.yml"), "existing evidence");
  assert.throws(() => retainInputs(here, workflow, conflict), { code: "EEXIST" });
  assert.equal(
    fs.readFileSync(path.join(conflict, "inputs", "registered-workflow.yml"), "utf8"),
    "existing evidence",
  );
  const changed = path.join(control, "changed"),
    foreignWorkflow = path.join(control, "foreign-workflow.yml");
  fresh(changed);
  fs.writeFileSync(foreignWorkflow, "different registered workflow");
  assert.throws(() => retainInputs(here, foreignWorkflow, changed));
  assert(!fs.existsSync(path.join(changed, "inputs", "registered-workflow.yml")));
  t.diagnostic(`source-only input-retention fixtures: ${control}`);
});
