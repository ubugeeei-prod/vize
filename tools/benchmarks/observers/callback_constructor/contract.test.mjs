import test from "node:test";
import { SMALLVEC, validateSmallvecWorkspace } from "./dependency-contract.mjs";
import assert from "node:assert/strict";
import { validateBuild, assertRuntimeIdentity, validateBindings, validateCatalogs, validateCases, validateCapture, validateCapturePair, validateObservation, validateMemory, validateElf, validateOverlay, parseReply, parsePeakRss, assertCompletePairs, assertCompleteAllocations, validateCaptures, catalog, SOURCE_BASE, SOURCE, TARGETS, PAIRS, MEMORY_PAIRS, OPERATIONS, ARCHES, variantIds } from "./contract.mjs";
import { HEAD, OVERLAYS, raw, clone, elf, buildFixture, build, variants, plans, captureFixture, capture, observation, memory, TIME } from "./contract-fixtures.mjs";
const plan = (id) => plans.find((value) => value.case.id === id);
const simple = plan("full-1"), corrected = plan("traversal-batch-17");
const checkBuild = (f) => validateBuild(f.binding, f.records, f.rustc, f.binary, HEAD, OVERLAYS);
const mutate = (value, edit) => { const copy = clone(value); edit(copy); return copy; };
const editPacket = (artifacts, file, edit) => { const value = JSON.parse(artifacts[file]); edit(value); artifacts[file] = JSON.stringify(value); };

test("24 independent strata include true32 boundary, total-only, duplicates and every traversal", () => {
  assert.equal(plans.length, 24); assert.equal(PAIRS, 31); assert.equal(MEMORY_PAIRS, 3);
  assert.equal(plan("memberships-103").total_memberships, 103);
  assert.equal(plan("memberships-104").total_memberships, 104);
  assert.equal(plan("memberships-105").total_memberships, 105);
  assert.deepEqual(plan("e64-d50").bucket_lengths, [64, 0, 0, 0, 50, 0]);
  assert.equal(plan("full-10923-total-wide-only").total_memberships, 65538);
  assert.equal(plan("full-10923-total-wide-only").first_five_ends[4], 54615);
  assert.equal(plan("full-13108-boundary-wide").first_five_ends[4], 65540);
  assert.equal(plan("elements-65536-boundary-wide").first_five_ends[0], 65536);
  assert(plan("mixed-boundary-wide").first_five_ends[4] > 65535);
  assert.equal(plan("all-traversals-duplicates").duplicate_instances, 2);
  for (const arch of ARCHES) {
    const v = build(`head-${arch}-normal`);
    validateCases(raw({ schema: 1, observer: "callback-constructor", command: "list", pointer_bits: v.bits, cases: catalog() }), v);
  }
});

test("catalog rejects missing, extra, duplicate, reordered and changed recipes/windows", () => {
  const variant = build("head-i686-normal");
  const valid = { schema: 1, observer: "callback-constructor", command: "list", pointer_bits: 32, cases: catalog() };
  for (const edit of [v => v.cases.pop(), v => v.cases.push(v.cases[0]), v => v.cases[1] = v.cases[0], v => v.cases.reverse(), v => v.cases[0].case.warmups++, v => v.cases[4].case.groups[0].count++, v => v.pointer_bits = 64]) assert.throws(() => validateCases(raw(mutate(valid, edit)), variant));
});

test("one JSON line only, complete native target header, no relabeled64-bit ELF", () => {
  assert.deepEqual(parseReply('{"a":1}\n'), { a: 1 });
  for (const value of ["", "{}", "{}\n{}\n", "\n{}\n", "{}\n\n", "{}\nnoise", "{}\r\n\r\n"]) assert.throws(() => parseReply(value));
  for (const arch of ARCHES) assert.equal(validateElf(elf(arch), arch).bits, TARGETS[arch].bits);
  assert.throws(() => validateElf(elf("x86_64"), "i686"));
  for (const edit of [b => b[5] = 2, b => b.writeUInt16LE(62, 18), b => b.writeUInt16LE(0, 44), b => b.writeUInt32LE(1000, 68), b => b.writeUInt32LE(0, 76)]) { const b = elf("i686"); edit(b); assert.throws(() => validateElf(b, "i686")); }
  assert.throws(() => validateElf(elf("x86_64").subarray(0, 100), "x86_64"));
});

test("actual Cargo source, executable, freshness, target, features, profile and example-only cfg bind ELF", () => {
  for (const id of variantIds()) checkBuild(buildFixture(id));
  const edits = [
    f => f.binding.sha = "f4601c2edfee871c9fbb6ed55937d9788a74ce48", f => f.binding.tree = "0".repeat(40),
    f => f.records[0].fresh = true, f => f.records[0].executable += "-wrong", f => f.records[0].manifest_path = "/wrong/Cargo.toml",
    f => f.records[0].target.src_path += ".copy", f => f.records[0].package_id = "registry+https://registry#vize_patina@0.1.0",
    f => f.records[0].target.kind = ["bin"], f => f.records[0].features = ["retained-tsrx"], f => f.records[0].profile.opt_level = "2",
    f => f.records[0].profile.debug_assertions = true, f => f.records[0].profile.overflow_checks = true, f => f.records[0].profile.test = true,
    f => f.records.at(-1).success = false, f => f.records.push({ reason: "build-finished", success: true }), f => f.records.push({ reason: "compiler-message" }),
    f => f.records.splice(1, 0, clone(f.records[0])), f => f.binding.elf_sha256 = "0".repeat(64), f => f.binary = elf("i686"),
    f => f.rustc += " --target i686-unknown-linux-gnu", f => f.rustc += " --cfg callback_constructor_instrumented",
    f => f.rustc += " --cfg invented_feature", f => f.rustc += " -C opt-level=2", f => f.rustc += " -C panic=abort", f => f.rustc += " -C target-cpu=native",
  ];
  for (const edit of edits) { const f = buildFixture(); edit(f); assert.throws(() => checkBuild(f)); }
  const base = buildFixture("base-x86_64-normal"); base.binding.sha = HEAD.sha; assert.throws(() => checkBuild(base));
  const instrumented = buildFixture("head-i686-instrumented"); instrumented.rustc = instrumented.rustc.replace(" --cfg callback_constructor_instrumented", ""); assert.throws(() => checkBuild(instrumented));
});

test("frozen overlay and complete eight-variant custody reject changes, duplicates and reorderings", () => {
  validateOverlay(OVERLAYS); validateBindings(variants());
  const changed = { ...OVERLAYS, "main.rs": Buffer.from("changed") }; assert.throws(() => validateOverlay(changed));
  assert.throws(() => validateOverlay({ ...OVERLAYS, "fake.rs": Buffer.from("") }));
  const missing = { ...OVERLAYS }; delete missing["main.rs"]; assert.throws(() => validateOverlay(missing));
  for (const rows of [variants().slice(1), [...variants(), variants()[0]], [...variants()].reverse(), variants().map((v, i) => i === 1 ? variants()[0] : v), variants().map(v => ({ ...v }))]) assert.throws(() => validateBindings(rows));
});

test("all complete named capture artifacts authenticate exact ordinary reference, order and Unicode spans", () => {
  const variant = build("head-x86_64-normal"), fixture = captureFixture(variant, simple);
  const result = validateCapture(fixture.raw, fixture.artifacts, variant, simple); assert.equal(result.functional_pass, true);
  const edits = [
    a => delete a["reference.packet"], a => a["extra.packet"] = "[]", a => a["source.txt"] = SOURCE.replace("雪", "x"),
    a => editPacket(a, "registry.json", rows => rows[0][1]++), a => editPacket(a, "registry.json", rows => rows.push(rows[0])),
    a => editPacket(a, "individual.packet", rows => rows.reverse()), a => editPacket(a, "individual.packet", rows => rows[0][1].pop()),
    a => editPacket(a, "individual.packet", rows => rows[0][1][0].rule = 1),
    a => editPacket(a, "reference.packet", rows => rows.reverse()), a => editPacket(a, "cold.packet", rows => rows.pop()),
    a => editPacket(a, "repeat.packet", rows => rows.reverse()),
    a => editPacket(a, "individual.packet", rows => rows[0][1][2].start = Buffer.from(SOURCE).indexOf("雪") + 1),
    a => editPacket(a, "witness.json", w => w.expected.count++),
  ];
  for (const edit of edits) { const a = clone(fixture.artifacts); edit(a); assert.throws(() => validateCapture(fixture.raw, a, variant, simple)); }
  for (const edit of [r => r.status = 2, r => r.stderr = "warning", r => r.signal = "SIGTERM", r => r.stdout += "{}\n"]) assert.throws(() => validateCapture(mutate(fixture.raw, edit), fixture.artifacts, variant, simple));
});

test("only exact missing original Batch element hooks are classified, and exit2 is never green", () => {
  for (const id of ["traversal-batch-17", "traversal-batch-conditionals-17", "all-traversals-duplicates"]) {
    const p = plan(id), base = build("base-i686-normal"), head = build("head-i686-normal");
    const left = capture(base, p), right = capture(head, p);
    assert.equal(left.expected_exit, 2); assert.equal(left.functional_pass, false); assert.equal(left.known_baseline_failure, true);
    assert.equal(right.expected_exit, 0); assert.equal(right.functional_pass, true);
    assert.deepEqual(validateCapturePair(left, right), { construct: true, callbacks: false, baseline_functional_pass: false, candidate_functional_pass: true });
    const fixture = captureFixture(base, p);
    assert.throws(() => validateCapture({ ...fixture.raw, status: 0 }, fixture.artifacts, base, p));
    const wrong = clone(fixture.artifacts); editPacket(wrong, "cold.packet", rows => rows.shift()); wrong["repeat.packet"] = wrong["cold.packet"];
    assert.throws(() => validateCapture(fixture.raw, wrong, base, p));
    const fakeGreen = captureFixture(head, p); assert.throws(() => validateCapture(fakeGreen.raw, fakeGreen.artifacts, base, p));
    const fakeGap = captureFixture(base, p); assert.throws(() => validateCapture(fakeGap.raw, fakeGap.artifacts, head, p));
  }
});

test("normal null counters, real zero instrumentation, signed live deltas, exact iteration and callback summaries", () => {
  for (const id of variantIds()) for (const operation of OPERATIONS) {
    const variant = variants().find(v => v.id === id), cap = capture(variant, simple), value = observation(variant, simple, cap, operation);
    validateObservation(raw(value), variant, simple, cap, operation);
    const edits = [v => v.pointer_bits = variant.bits === 32 ? 64 : 32, v => v.operation = operation === "construct" ? "callbacks" : "construct", v => v.warm.iterations++, v => v.cold.elapsed_ns = 0, v => v.plan.entries++, v => v.capture_parity = false, v => v.comparable = false];
    if (variant.mode === "normal") edits.push(v => v.cold.calls = 0, v => v.warm.peak_bytes_over_start = 0, v => v.cold.live_bytes_change = 0);
    else edits.push(v => v.cold.calls = null, v => v.cold.calls = -1, v => v.cold.peak_bytes_over_start = -1, v => v.cold.live_bytes_change = 1, v => v.allocator = "counting-mimalloc");
    if (operation === "callbacks") edits.push(v => v.cold.summary.count--, v => v.warm.summary.checksum ^= 1);
    for (const edit of edits) assert.throws(() => validateObservation(raw(mutate(value, edit)), variant, simple, cap, operation));
    if (variant.mode === "instrumented") validateObservation(raw(mutate(value, v => v.cold.live_bytes_change = -8)), variant, simple, cap, operation);
  }
});

test("both source-side corrected callbacks remain non-comparable, while constructor rows remain same-work", () => {
  for (const role of ["base", "head"]) {
    const variant = build(`${role}-x86_64-normal`), cap = capture(variant, corrected);
    for (const operation of OPERATIONS) {
      const value = observation(variant, corrected, cap, operation); validateObservation(raw(value), variant, corrected, cap, operation);
      assert.equal(value.comparable, operation === "construct");
      assert.throws(() => validateObservation(raw(mutate(value, v => { v.comparable = !v.comparable; v.comparability = v.comparable ? "same-work" : "non-comparable-functional-correction"; })), variant, corrected, cap, operation));
    }
  }
});

test("capture/observation binding rejects mixed source, architecture, instrumentation and unvalidated captures", () => {
  const a = build("head-x86_64-normal"), b = build("head-i686-normal"), c = build("head-x86_64-instrumented"), d = build("base-x86_64-normal");
  const cap = capture(a, simple), value = observation(a, simple, cap, "callbacks");
  for (const wrong of [b, c, d]) assert.throws(() => validateObservation(raw(value), wrong, simple, cap, "callbacks"));
  assert.throws(() => validateObservation(raw(value), a, simple, { ...cap }, "callbacks"));
  assert.throws(() => validateCapturePair(capture(d, simple), capture(b, simple)));
});

test("memory requires native success, exact16 full calls and unique positive GNU RSS", () => {
  const variant = build("head-i686-normal"), cap = capture(variant, simple);
  for (const operation of OPERATIONS) {
    const value = memory(variant, simple, cap, operation); assert.equal(validateMemory(raw(value), TIME, variant, simple, cap, operation).peak_rss_bytes, 12288);
    for (const edit of [v => v.iterations = 15, v => v.summary.count++, v => v.pointer_bits = 64]) assert.throws(() => validateMemory(raw(mutate(value, edit)), TIME, variant, simple, cap, operation));
    assert.throws(() => validateMemory({ ...raw(value), status: 9 }, TIME, variant, simple, cap, operation));
    assert.throws(() => validateMemory({ ...raw(value), signal: "SIGKILL" }, TIME, variant, simple, cap, operation));
  }
  for (const text of ["", TIME.replace(": 12", ": 0"), TIME.replace("status: 0", "status: 2"), TIME + TIME, TIME + "Command terminated by signal 9\n", TIME.replace("12", "99999999999999999999")]) assert.throws(() => parsePeakRss(text));
});

function scheduled(kind) {
  const pairs = kind === "timing" ? PAIRS : MEMORY_PAIRS;
  const rows = [];
  for (const arch of ARCHES) for (const operation of OPERATIONS) for (const p of plans) for (let pair = 0; pair < pairs; pair++) rows.push({ arch, operation, case_id: p.case.id, pair, first: pair % 2 ? "head" : "base", base: null, head: null });
  return rows;
}
function prefix(rows, kind, captures) {
  for (const row of rows.slice(0, kind === "timing" ? PAIRS : MEMORY_PAIRS)) for (const role of ["base", "head"]) {
    const variant = variants().find(v => v.id === `${role}-${row.arch}-normal`), p = plans[0], cap = capture(variant, p);
    captures.set(`${variant.id}/${p.case.id}`, cap);
    row[role] = { variant_id: variant.id, source_sha: variant.sha, raw: raw(kind === "timing" ? observation(variant, p, cap, row.operation) : memory(variant, p, cap, row.operation)), ...(kind === "memory" ? { time_text: TIME } : {}) };
  }
}

test("full fixed schedules reject missing/extra/reordered pairs, wrong first side and mixed envelope custody", () => {
  for (const kind of ["timing", "memory"]) {
    const rows = scheduled(kind), caps = new Map(); prefix(rows, kind, caps);
    for (const edit of [v => v.pop(), v => v.push(v[0]), v => [v[0], v[1]] = [v[1], v[0]], v => v[0].pair++, v => v[0].first = "head", v => v[0].arch = "i686", v => v[0].operation = "callbacks", v => v[0].case_id = "missing", v => v[0].base.source_sha = HEAD.sha, v => v[0].head.variant_id = "head-i686-normal", v => v[0].head.raw.status = 2]) assert.throws(() => assertCompletePairs(mutate(rows, edit), variants(), caps, kind));
    // The first full31/3-pair stratum passes; the next absent capture cannot.
    assert.throws(() => assertCompletePairs(rows, variants(), caps, kind), /full named capture|must be validated|object/u);
  }
});

test("allocation and full capture cohorts reject wrong totals, duplicates, ordering and source mixing", () => {
  assert.throws(() => assertCompleteAllocations([], variants(), new Map()));
  assert.throws(() => validateCaptures([], variants()));
  const allocations = ARCHES.flatMap(arch => OPERATIONS.flatMap(operation => plans.flatMap(p => ["base", "head"].map(role => ({ arch, operation, case_id: p.case.id, role, observation: null })))));
  const captures = new Map();
  for (const row of allocations.slice(0, 2)) {
    const variant = variants().find(v => v.id === `${row.role}-${row.arch}-instrumented`), p = plans[0], cap = capture(variant, p); captures.set(`${variant.id}/${p.case.id}`, cap);
    row.observation = { variant_id: variant.id, source_sha: variant.sha, raw: raw(observation(variant, p, cap, row.operation)) };
  }
  for (const edit of [v => v.pop(), v => v.push(v[0]), v => v[1] = v[0], v => v.reverse(), v => v[0].observation.variant_id = "base-x86_64-normal", v => v[0].observation.source_sha = HEAD.sha]) assert.throws(() => assertCompleteAllocations(mutate(allocations, edit), variants(), captures));
});


test("all eight native catalogs are mandatory and source/arch/mode envelopes cannot be swapped", () => {
  const rows = variants().map(v => ({ variant_id: v.id, source_sha: v.sha, raw: raw({ schema: 1, observer: "callback-constructor", command: "list", pointer_bits: v.bits, cases: catalog() }) }));
  validateCatalogs(rows, variants());
  for (const edit of [v => v.pop(), v => v.push(v[0]), v => v.reverse(), v => v[1] = v[0], v => v[0].source_sha = HEAD.sha, v => v[0].raw.status = 2]) assert.throws(() => validateCatalogs(mutate(rows, edit), variants()));
});

test("complete capture cohort retains exact totals, ordering, source and variant custody", () => {
  const rows = variants().flatMap(v => plans.map(p => ({ variant_id: v.id, source_sha: v.sha, case_id: p.case.id, raw: null, artifacts: null })));
  const firstVariant = variants()[0], fixture = captureFixture(firstVariant, plans[0]); rows[0].raw = fixture.raw; rows[0].artifacts = fixture.artifacts;
  for (const edit of [v => v.pop(), v => v.push(v[0]), v => v[1] = v[0], v => v.reverse(), v => v[0].case_id = "document-17", v => v[0].variant_id = "base-i686-normal", v => v[0].source_sha = HEAD.sha]) assert.throws(() => validateCaptures(mutate(rows, edit), variants()));
});

test("large real-width recipes validate every full packet ID and cannot truncate at65535", () => {
  for (const id of ["full-13108-boundary-wide", "elements-65536-boundary-wide"]) {
    const p = plan(id), base = build("base-i686-normal"), head = build("head-i686-normal");
    const left = capture(base, p), right = capture(head, p);
    assert.equal(validateCapturePair(left, right).construct, true);
    assert(left.witness.expected.count > 65535);
    const fixture = captureFixture(head, p);
    const packets = JSON.parse(fixture.artifacts["cold.packet"]);
    assert(packets.some(event => event.rule === p.unique_instances - 1));
    packets.pop(); fixture.artifacts["cold.packet"] = JSON.stringify(packets); fixture.artifacts["repeat.packet"] = fixture.artifacts["cold.packet"];
    assert.throws(() => validateCapture(fixture.raw, fixture.artifacts, head, p));
  }
});


test("expected strata cannot be mutated by a caller or supplied as a self-consistent invented case", () => {
  assert.throws(() => ARCHES.reverse()); assert.throws(() => TARGETS.i686.bits = 64);
  const variant = build("head-x86_64-normal"), altered = clone(simple); altered.case.id = "invented-full-1";
  const f = captureFixture(variant, altered);
  assert.throws(() => validateCapture(f.raw, f.artifacts, variant, altered));
});


test("independent target runtime custody rejects wrong path and hostile ELF substitution", () => {
  const f = buildFixture("head-i686-normal"), variant = checkBuild(f);
  assertRuntimeIdentity(variant, variant.executable, f.binary, f.binary);
  assert.throws(() => assertRuntimeIdentity(variant, variant.executable + "-copy", f.binary, f.binary));
  const changed = Buffer.from(f.binary); changed[129] ^= 1;
  assert.throws(() => assertRuntimeIdentity(variant, variant.executable, changed, f.binary));
  assert.throws(() => assertRuntimeIdentity(variant, variant.executable, f.binary, changed));
  assert.throws(() => assertRuntimeIdentity(variant, variant.executable, elf("x86_64"), f.binary));
  assert.throws(() => assertRuntimeIdentity({ ...variant }, variant.executable, f.binary, f.binary));
});

test("actual smallvec dependency must have the exact source-side feature set and fresh owning lib receipt", () => {
  for (const id of variantIds()) {
    const valid = buildFixture(id), dependency = valid.records[1];
    assert.deepEqual(checkBuild(valid).smallvec.record, dependency);
    assert.deepEqual(dependency.features, id.startsWith("head-") ? ["const_generics", "serde", "union"] : ["serde", "union"]);
    for (const edit of [
      f => f.records.splice(1, 1), f => f.records.splice(1, 0, clone(f.records[1])),
      f => f.records[1].features = ["union"], f => f.records[1].features = ["serde"],
      f => f.records[1].features.push("write"), f => f.records[1].features.reverse(),
      f => f.records[1].features = id.startsWith("head-") ? ["serde", "union"] : ["const_generics", "serde", "union"],
      f => f.records[1].package_id = f.records[1].package_id.replace("1.16.3", "1.16.2"),
      f => f.records[1].package_id = "path+file:///replacement#smallvec@1.16.3",
      f => f.records[1].manifest_path = "/outside/Cargo.toml", f => f.records[1].target.src_path += ".copy",
      f => f.records[1].target.kind = ["example"], f => f.records[1].target.crate_types = ["proc-macro"],
      f => f.records[1].target.edition = "2024", f => f.records[1].target.name = "other",
      f => f.records[1].fresh = true, f => f.records[1].executable = "/substituted-executable",
      f => f.records[1].profile.opt_level = "2", f => f.records[1].profile.test = true,
      f => f.records[1].profile.debug_assertions = true, f => f.records[1].profile.overflow_checks = true,
      f => f.records[1].profile.debuginfo = 2, f => f.records[1].filenames.pop(),
      f => f.records[1].filenames.reverse(), f => f.records[1].filenames[0] = "/wrong-target/libsmallvec-0123456789abcdef.rlib",
      f => f.records[1].filenames[1] = f.records[1].filenames[1].replace("0123456789abcdef", "fedcba9876543210"),
    ]) { const changed = buildFixture(id); edit(changed); assert.throws(() => checkBuild(changed)); }
    const attested = checkBuild(buildFixture(id));
    assert.throws(() => attested.smallvec.record.features.push("write"));
    assert.throws(() => attested.smallvec.record.profile.opt_level = "2");
  }
});

test("physical workspace dependency declaration and lock pin permit only the reviewed const_generics delta", () => {
  const lock = Buffer.from(`[[package]]\nname = "smallvec"\nversion = "1.16.3"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\nchecksum = "${SMALLVEC.archive_sha256}"\ndependencies = [\n "serde",\n]\n`);
  for (const role of ["base", "head"]) {
    const declaration = `smallvec = { version = "=1.16.3", features = ${role === "head" ? '["const_generics", "union"]' : '["union"]'} }\n`, cargo = Buffer.from(declaration);
    validateSmallvecWorkspace(cargo, lock, role);
    for (const text of [declaration + declaration, declaration.replace("1.16.3", "1.16.2"), declaration.replace('"union"', '"write"'), declaration.replace('"union"', '"serde", "union"'), ""])
      assert.throws(() => validateSmallvecWorkspace(Buffer.from(text), lock, role));
    for (const text of [lock.toString().replace("1.16.3", "1.16.2"), lock.toString().replace(SMALLVEC.archive_sha256, "0".repeat(64)), lock.toString() + lock.toString(), lock.toString().replace(' "serde",', ' "unexpected",'), ""])
      assert.throws(() => validateSmallvecWorkspace(cargo, Buffer.from(text), role));
    assert.throws(() => validateSmallvecWorkspace(cargo, lock, role === "head" ? "base" : "head"));
  }
});
