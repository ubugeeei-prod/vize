// Correctness only: node this.mts <log-directory>, or --self-test (no Rust/processes).
// Required files: l3-query.log, l3-combined.log, resident.log, corpus.log,
// corpus.paths0 (the actual tracked Vue NUL manifest), adapter.jsonl, and
// l3-all-build.jsonl, l3-all-binary.path, l3-all-binary.{before,after}.sha256,
// l3-all.list.log, l3-all.log, static-hoist.log. --l3-binary selects, never runs, a Cargo artifact.
import { readFile } from "node:fs/promises";
import { readFileSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const SCHEMA = "vize.resident-static-ab.v2";
const PREFIX = "decision::template_queries::";
const L3 = [
  "publication::tests::every_description_preserves_the_original_bytes_and_uses_static_storage",
  "tests::depth::deep_external_queries_keep_the_original_small_stack_boundary",
  "tests::empty_and_root_leaf_queries_do_not_invent_owner_rows",
  "tests::host_empty_arms_keep_the_original_ids_and_enclosing_depth",
  "tests::jsx_control_and_child_value_keep_the_original_decisions_and_ids",
  "tests::original_query_rows_remarks_and_provenance_keep_the_same_public_values",
].map((name) => PREFIX + name);
const COMBINED_FEATURES = ["client-server-decisions", "static-hoist-decisions", "template-queries"];
const STATIC = [
  "all_static_columns_match_across_bindings_children_and_namespaces",
  "empty_and_text_only_artifacts_do_not_invent_static_owners",
  "optional_repository_corpus_compares_every_lowered_template",
  "static_hoist_decisions::paired::paired_client_static_columns_match_l2_and_separate_target_walks_at_both_sizes",
  "static_hoist_decisions::paired::paired_original_namespace_slot_and_control_refusals_remain_exact",
];
const RESIDENT = [
  "changes_to_source_frames_reuse_the_pass_and_changes_to_the_body_recompute_it",
  "diagnostic_labels_and_each_proof_link_follow_the_current_body",
  "shared_owner_queries_preserve_empty_foreign_slot_and_recovered_source_frames",
  "source_owners_preserve_identity_and_release_edited_text",
].map((name) => "template::tests::" + name);
const CORPUS = "template::tests::original_files_match_clean_semantic_rows_and_complete_diagnostics";
const SCENES = ["fresh-document", "same-arc", "equal-arc-roundtrip", "prefix-roundtrip", "body-roundtrip", "damaged-roundtrip", "lifecycle"];
const CALLS = [1, 1, 2, 2, 2, 2, 5];
const GROUPS = [1, 0, 0, 0, 2, 2, 3];
const SOURCE_FRAME = [
  "whole_block_is_base_zero",
  "block_requires_the_exact_root_slice",
  "block_rejects_non_boundary_ranges",
  "span_validation_checks_bounds_order_and_utf8_boundaries",
  "zero_width_positions_are_clamped_to_the_block",
  "span::root_span_selects_the_actual_unicode_slice_and_empty_positions",
  "span::root_span_does_not_replace_the_root_with_foreign_equal_bytes",
  "span::root_span_preserves_the_previous_read_errors_for_every_small_range",
].map((name) => "source_frame::tests::" + name);
const DOC_METHOD = "davinci/vize_l0/src/source_frame.rs - source_frame::SourceBlock::from_root_span";
const SOURCE_FRAME_DOCS = [DOC_METHOD + " (line 99)", DOC_METHOD + " (line 110) - compile fail", DOC_METHOD + " (line 118) - compile fail"];
function fail(message: string): never { throw new Error(message); }
function same(actual: unknown, expected: unknown, label: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(label + ": unexpected value");
}
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function object(value: unknown, keys: string[], label: string): Record<string, unknown> {
  if (!isObject(value)) fail(label + ": expected object");
  same(Object.keys(value).sort(), [...keys].sort(), label + " keys");
  return value;
}
function natural(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) fail(label + ": invalid integer");
  return value;
}
function parsed(text: string): unknown { const value: unknown = JSON.parse(text); return value; }

export function validateTests(raw: string, passed: string[], ignored: string[], label: string, filtered?: number): void {
  const foundPassed: string[] = [], foundIgnored: string[] = [], summaries: number[][] = [], running: number[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const test = /^test ([A-Za-z0-9_:]+) \.\.\. (ok|ignored(?:, .+)?|FAILED)$/.exec(line);
    if (test) {
      const name = test[1], status = test[2];
      if (!name || !status || status === "FAILED") fail(label + ": failed/malformed test");
      (status === "ok" ? foundPassed : foundIgnored).push(name);
    } else if (line.startsWith("test ") && !line.startsWith("test result:")) fail(label + ": malformed test status");
    const summary = /^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out; finished in [\d.]+s$/.exec(line);
    if (summary) summaries.push(summary.slice(1).map(Number));
    else if (line.startsWith("test result:")) fail(label + ": unsuccessful/malformed summary");
    const count = /^running (\d+) tests?$/.exec(line);
    if (count) running.push(Number(count[1]));
  }
  same([...foundPassed].sort(), [...passed].sort(), label + " exact passed names");
  same([...foundIgnored].sort(), [...ignored].sort(), label + " exact ignored names");
  same(running, [passed.length + ignored.length], label + " announced count");
  if (summaries.length !== 1) fail(label + ": expected one binary summary");
  const summary = summaries[0];
  if (!summary) fail(label + ": missing summary");
  same(summary.slice(0, 4), [passed.length, 0, ignored.length, 0], label + " summary counts");
  if (filtered !== undefined) same(summary[4], filtered, label + " filtered count");
}

export function validateSourceFrameDocs(raw: string): void {
  const passed: string[] = [], running: number[] = [], summaries: number[][] = [];
  let pending: string | null = null;
  for (const line of raw.split(/\r?\n/)) {
    const start = /^test (.+) \.\.\. (.*)$/.exec(line);
    if (start) {
      if (pending !== null) fail("unfinished source-frame doctest");
      const name = (start[1] ?? "").replace("SourceBlock<'a>", "SourceBlock"), status = start[2];
      if (!SOURCE_FRAME_DOCS.includes(name)) fail("foreign source-frame doctest occurrence");
      if (status === "ok") passed.push(name);
      else if (status === "" || status?.startsWith("error[")) pending = name;
      else fail("unsuccessful source-frame doctest");
    } else if (line === "ok") {
      if (pending === null) fail("detached doctest completion");
      passed.push(pending); pending = null;
    } else if (line.startsWith("test ") && !line.startsWith("test result:")) fail("malformed source-frame doctest status");
    const count = /^running (\d+) tests?$/.exec(line);
    if (count) running.push(Number(count[1]));
    const summary = /^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out; finished in [\d.]+s$/.exec(line);
    if (summary) summaries.push(summary.slice(1).map(Number));
    else if (line.startsWith("test result:")) fail("failed source-frame doctest summary");
  }
  if (pending !== null) fail("unterminated source-frame doctest");
  same([...passed].sort(), [...SOURCE_FRAME_DOCS].sort(), "exact three authored source-frame doctests");
  if (summaries.length === 0 || summaries.length > 3 || summaries.some((row) => row.some((value) => !Number.isSafeInteger(value) || value < 0) || row[0] === 0 || row[1] !== 0 || row[2] !== 0 || row[3] !== 0)) fail("invalid source-frame doctest groups");
  same(running, summaries.map((row) => row[0]), "actual doctest group counts");
  same(summaries.reduce((total, row) => total + (row[0] ?? 0), 0), 3, "three genuine doctest passes");
  const errors = [...raw.matchAll(/error\[(E\d{4})\]:/g)].map((match) => match[1]).sort();
  same(errors, ["E0502", "E0597"], "actual mutation/escaped-owner compiler diagnostics");
}

export function validateCorpus(raw: string, manifest: Buffer): Record<string, number> {
  const paths = manifestPaths(manifest);
  validateTests(raw, [CORPUS], [], "corpus");
  const markers = raw.split(/\r?\n/).filter((line) => line.startsWith("resident_templates "));
  if (markers.length !== 1) fail("expected one actual corpus marker");
  const match = /^resident_templates utf8=(\d+) non_utf8=(\d+) admitted=(\d+) decisions=(\d+) diagnostics=(\d+) owners=(\d+)$/.exec(markers[0] ?? "");
  if (!match) fail("malformed corpus marker");
  const numbers = match.slice(1).map(Number);
  if (numbers.some((value) => !Number.isSafeInteger(value) || value < 0)) fail("invalid corpus counts");
  const [utf8, non_utf8, admitted, decisions, diagnostics, owners] = numbers;
  if (utf8 === undefined || non_utf8 === undefined || admitted === undefined || decisions === undefined || diagnostics === undefined || owners === undefined) fail("missing corpus counts");
  if (utf8 + non_utf8 !== paths.length || utf8 <= 0 || admitted <= 0 || admitted > utf8 || decisions <= 0 || owners <= 0) fail("corpus work/count mismatch");
  return { tracked_paths: paths.length, utf8, non_utf8, admitted, decisions, diagnostics, owners };
}

function manifestPaths(manifest: Buffer): string[] {
  if (manifest.length === 0 || manifest[manifest.length - 1] !== 0) fail("corpus manifest must be NUL terminated");
  const decoded = manifest.toString("utf8");
  if (!Buffer.from(decoded).equals(manifest)) fail("corpus paths must be UTF-8");
  const paths = decoded.slice(0, -1).split("\0");
  if (paths.some((path) => !path.endsWith(".vue") || path.startsWith("/") || path.split("/").includes("..")) || new Set(paths).size !== paths.length) fail("invalid/duplicate corpus path");
  return paths;
}

export function selectL3Binary(raw: string, sourceRoot: string): string {
  if (!isAbsolute(sourceRoot) || resolve(sourceRoot) !== sourceRoot) fail("L3 source root must be absolute and canonical");
  const binaries: string[] = [], finished: boolean[] = [];
  for (const line of raw.trimEnd().split(/\r?\n/)) {
    const value = parsed(line);
    if (!isObject(value) || typeof value.reason !== "string") fail("invalid Cargo JSON record");
    if (value.reason === "build-finished") {
      if (typeof value.success !== "boolean") fail("invalid Cargo completion");
      finished.push(value.success);
    }
    if (value.reason !== "compiler-artifact" || !isObject(value.target) || value.target.name !== "vize_l3") continue;
    if (!isObject(value.profile)) fail("invalid L3 Cargo profile");
    if (value.profile.test !== true || value.executable === null) continue;
    same(value.target.kind, ["lib"], "L3 target kind");
    same(value.target.src_path, resolve(sourceRoot, "davinci/vize_l3/src/lib.rs"), "L3 source path");
    same(value.manifest_path, resolve(sourceRoot, "davinci/vize_l3/Cargo.toml"), "L3 manifest path");
    if (!Array.isArray(value.features) || value.features.some((item: unknown) => typeof item !== "string")) fail("invalid L3 Cargo features");
    same([...value.features].sort(), COMBINED_FEATURES, "L3 combined features");
    const executable = value.executable;
    const prefix = resolve(sourceRoot, "target/ci/build/vize_l3") + "/";
    if (typeof executable !== "string" || !executable.startsWith(prefix) || !/^([0-9a-f]{16})\/out\/vize_l3-\1$/.test(executable.slice(prefix.length)) || resolve(executable) !== executable) fail("invalid pinned Cargo 1.100 L3 executable path");
    same(value.filenames, [executable], "one Cargo artifact filename matching executable");
    binaries.push(executable);
  }
  same(finished, [true], "one successful Cargo build");
  if (binaries.length !== 1 || binaries[0] === undefined) fail("expected one physical combined L3 test binary");
  return binaries[0];
}

export function validateAllL3(list: string, raw: string): string[] {
  const names: string[] = [], summaries: string[] = [];
  for (const line of list.split(/\r?\n/)) {
    if (line === "") continue;
    const test = /^([A-Za-z0-9_:]+): test$/.exec(line);
    if (test?.[1]) names.push(test[1]);
    else if (/^\d+ tests, \d+ benchmarks$/.test(line)) summaries.push(line);
    else fail("invalid L3 physical test inventory line");
  }
  same(summaries, ["67 tests, 0 benchmarks"], "physical L3 inventory summary");
  if (names.length !== 67 || new Set(names).size !== 67 || L3.some((name) => !names.includes(name))) fail("incomplete/duplicate physical L3 inventory");
  validateTests(raw, names, [], "all combined L3", 0);
  return names;
}

export function validateStaticCorpus(raw: string, manifest: Buffer): Record<string, number | boolean | string> {
  const paths = manifestPaths(manifest);
  if (paths.length !== 2148) fail("expected exactly 2148 tracked Vue files");
  validateTests(raw, STATIC, [], "static-hoist integration", 0);
  const markers = raw.split(/\r?\n/).filter((line) => line.startsWith("L3 static-hoist corpus:"));
  if (markers.length !== 1) fail("missing/duplicate mandatory static-hoist corpus marker");
  const match = /^L3 static-hoist corpus: scope=smoke closure_evidence=false files=(\d+) templates=(\d+) owners=(\d+) policies=3 divergences=0$/.exec(markers[0] ?? "");
  if (!match) fail("invalid static-hoist corpus scope or counts");
  const [files, templates, owners] = match.slice(1).map(Number);
  if (files !== paths.length || templates === undefined || owners === undefined || !Number.isSafeInteger(templates) || templates <= 0 || !Number.isSafeInteger(owners) || owners <= 0) fail("static-hoist corpus did not execute genuine positive work");
  return { scope: "smoke", closure_evidence: false, files, templates, owners, policies: 3, divergences: 0 };
}

export function validateAdapter(raw: string): string[] {
  const lines = raw.trimEnd().split(/\r?\n/);
  if (lines.length !== 15 || lines.some((line) => line.length === 0)) fail("adapter must emit exactly one header and fourteen cells");
  const header = object(parsed(lines[0] ?? ""), ["schema", "type", "mode", "allocator", "cells", "time_repetitions", "measurement_windows"], "header");
  same(header, { schema: SCHEMA, type: "process", mode: "validate", allocator: "CountingAllocator<System>", cells: 14, time_repetitions: 4096, measurement_windows: 0 }, "header");
  const ids: string[] = [];
  for (let index = 0; index < 14; index++) {
    const scene = index % 7, fixture = index < 7 ? "small" : "width64";
    const id = fixture + "/" + SCENES[scene], calls = CALLS[scene], groups = GROUPS[scene];
    if (calls === undefined || groups === undefined) fail("missing fixed descriptor");
    const row = object(parsed(lines[index + 1] ?? ""), ["schema", "type", "id", "mode", "window", "repetitions", "public_read_calls_per_request", "elapsed_ns", "alloc_calls", "peak_bytes_over_start", "live_bytes_over_start", "instruction_id", "fingerprint_hex", "work", "wire_source"], id);
    for (const [key, value] of Object.entries({ schema: SCHEMA, type: "cell", id, mode: "validate", window: "none", repetitions: 1, public_read_calls_per_request: calls, wire_source: "returned-report-and-observer-replay" })) same(row[key], value, id + "." + key);
    for (const key of ["elapsed_ns", "alloc_calls", "peak_bytes_over_start", "live_bytes_over_start", "instruction_id"]) same(row[key], null, id + "." + key);
    const hex = row.fingerprint_hex;
    if (typeof hex !== "string" || !/^(?:[0-9a-f]{2})+$/.test(hex)) fail(id + ": incomplete lowercase hex wire");
    const bytes = Buffer.from(hex, "hex"), wire = bytes.toString("utf8");
    if (!Buffer.from(wire).equals(bytes) || !wire.startsWith('(["(TemplateReport {') || !wire.endsWith("])")) fail(id + ": invalid lossless full Debug wire");
    const work = object(row.work, ["provenance", "actual_replay_read_calls", "group_entries", "group_exits", "pass_entries", "pass_exits"], id + " work");
    same(work.provenance, "separate-untimed-public-PassObserver-replay", id + " provenance");
    for (const [key, value] of Object.entries({ actual_replay_read_calls: calls, group_entries: groups, group_exits: groups, pass_entries: 2 * groups, pass_exits: 2 * groups })) same(natural(work[key], key), value, id + " work." + key);
    ids.push(id);
  }
  return ids;
}

function syntheticLog(passed: string[], ignored: string[] = []): string {
  return [`running ${passed.length + ignored.length} tests`, ...passed.map((name) => `test ${name} ... ok`), ...ignored.map((name) => `test ${name} ... ignored, directed corpus`), `test result: ok. ${passed.length} passed; 0 failed; ${ignored.length} ignored; 0 measured; 3 filtered out; finished in 0.01s`].join("\n");
}
export function selfTest(): void {
  const good = syntheticLog(L3);
  validateTests(good, L3, [], "positive");
  assert.throws(() => validateTests(good.replace(L3[0] ?? "", "wrong::test"), L3, [], "bad name"));
  assert.throws(() => validateTests(good + "\n" + good, L3, [], "duplicate binary"));
  assert.throws(() => validateTests(syntheticLog([]), L3, [], "zero tests"));
  validateTests(syntheticLog(RESIDENT, [CORPUS]), RESIDENT, [CORPUS], "resident");
  const corpus = syntheticLog([CORPUS]) + "\nresident_templates utf8=1 non_utf8=0 admitted=1 decisions=1 diagnostics=0 owners=1";
  validateCorpus(corpus, Buffer.from("a.vue\0"));
  assert.throws(() => validateCorpus(corpus, Buffer.from("a.vue\0b.vue\0")));
  const header = { schema: SCHEMA, type: "process", mode: "validate", allocator: "CountingAllocator<System>", cells: 14, time_repetitions: 4096, measurement_windows: 0 };
  const rows = ["small", "width64"].flatMap((fixture) => SCENES.map((scene, index) => ({ schema: SCHEMA, type: "cell", id: `${fixture}/${scene}`, mode: "validate", window: "none", repetitions: 1, public_read_calls_per_request: CALLS[index], elapsed_ns: null, alloc_calls: null, peak_bytes_over_start: null, live_bytes_over_start: null, instruction_id: null, fingerprint_hex: Buffer.from('(["(TemplateReport { fixture-only })"], [])').toString("hex"), work: { provenance: "separate-untimed-public-PassObserver-replay", actual_replay_read_calls: CALLS[index], group_entries: GROUPS[index], group_exits: GROUPS[index], pass_entries: 2 * (GROUPS[index] ?? -1), pass_exits: 2 * (GROUPS[index] ?? -1) }, wire_source: "returned-report-and-observer-replay" })));
  const stdout = [header, ...rows].map((row) => JSON.stringify(row)).join("\n");
  same(validateAdapter(stdout).length, 14, "positive adapter");
  assert.throws(() => validateAdapter(stdout.replace('"measurement_windows":0', '"measurement_windows":1')));
  assert.throws(() => validateAdapter(stdout.replace('"alloc_calls":null', '"alloc_calls":0')));
  assert.throws(() => validateAdapter(stdout.replace('"small/fresh-document"', '"small/same-arc"')));
  assert.throws(() => validateAdapter(stdout + "\n{}"));
  console.log("resident correctness validator: 12 original pure controls passed; no Rust or product execution");
  assert.throws(() => validateAdapter(stdout.replaceAll(SCHEMA, "vize.resident-static-ab.v1")));
  assert.throws(() => validateAdapter(stdout.replace('"time_repetitions":4096', '"time_repetitions":256')));
  console.log("resident v2 fixed-batch validator: 2 historical-packet refusals passed; no Rust or product execution");
  successorSelfTest();
  sourceFrameSelfTest();
}
function sourceFrameSelfTest(): void {
  let controls = 0; const check = (body: () => void) => { body(); controls++; };
  const unit = syntheticLog(SOURCE_FRAME);
  check(() => validateTests(unit, SOURCE_FRAME, [], "actual L0 frame positive"));
  check(() => assert.throws(() => validateTests(syntheticLog(SOURCE_FRAME.slice(0, 5)), SOURCE_FRAME, [], "missing new API tests")));
  check(() => assert.throws(() => validateTests(unit.replace(SOURCE_FRAME[0] ?? "", "other::test"), SOURCE_FRAME, [], "foreign test")));
  const docs = ["running 3 tests", ...SOURCE_FRAME_DOCS.map((name) => `test ${name} ... ok`), "error[E0502]: original mutation borrow", "error[E0597]: original escaped owner", "test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s"].join("\n");
  check(() => validateSourceFrameDocs(docs));
  const inline = ["running 2 tests", `test ${SOURCE_FRAME_DOCS[1]} ... error[E0502]: original mutation borrow`, "ok", `test ${SOURCE_FRAME_DOCS[2]} ... error[E0597]: original escaped owner`, "ok", "test result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s", "running 1 test", `test ${SOURCE_FRAME_DOCS[0]} ... ok`, "test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s"].join("\n");
  check(() => validateSourceFrameDocs(inline));
  check(() => assert.throws(() => validateSourceFrameDocs(docs.replace("E0502", "E0433"))));
  check(() => assert.throws(() => validateSourceFrameDocs(docs.replace("error[E0597]: original escaped owner", ""))));
  check(() => assert.throws(() => validateSourceFrameDocs(docs.replace(`test ${SOURCE_FRAME_DOCS[0]} ... ok\n`, ""))));
  check(() => assert.throws(() => validateSourceFrameDocs(docs.replace("davinci/vize_l0/src/source_frame.rs", "foreign/source_frame.rs"))));
  check(() => assert.throws(() => validateSourceFrameDocs(docs + "\ntest other::test ... ok")));
  console.log(`source-frame successor: ${controls} pure controls passed; source-derived log framing only, no Rust execution`);
}
function successorSelfTest(): void {
  const names = [...L3, ...Array.from({ length: 61 }, (_, index) => "source_inventory::test_" + index)];
  const list = names.map((name) => name + ": test").join("\n") + "\n67 tests, 0 benchmarks\n";
  const raw = syntheticLog(names).replace("3 filtered out", "0 filtered out");
  same(validateAllL3(list, raw), names, "all L3 positive");
  assert.throws(() => validateAllL3(list, syntheticLog([])));
  assert.throws(() => validateAllL3(list, raw.replace("test " + names[0] + " ... ok\n", "")));
  assert.throws(() => validateAllL3(list, raw.replace(names[0] ?? "", "renamed::test")));
  assert.throws(() => validateAllL3(list.replace("source_inventory::test_0", "other::test"), raw));
  assert.throws(() => validateAllL3(list, raw.replace("0 filtered out", "1 filtered out")));
  assert.throws(() => validateAllL3(list.replace(L3[0] ?? "", "other::required"), raw));
  const manifest = Buffer.from(Array.from({ length: 2148 }, (_, index) => index + ".vue\0").join(""));
  const staticRaw = syntheticLog(STATIC).replace("3 filtered out", "0 filtered out");
  const marker = "\nL3 static-hoist corpus: scope=smoke closure_evidence=false files=2148 templates=1 owners=1 policies=3 divergences=0";
  validateStaticCorpus(staticRaw + marker, manifest);
  assert.throws(() => validateStaticCorpus(staticRaw, manifest));
  assert.throws(() => validateStaticCorpus(staticRaw + marker.replace("templates=1", "templates=0"), manifest));
  assert.throws(() => validateStaticCorpus(staticRaw + marker.replace("owners=1", "owners=0"), manifest));
  assert.throws(() => validateStaticCorpus(staticRaw + marker.replace("files=2148", "files=2147"), manifest));
  assert.throws(() => validateStaticCorpus(staticRaw + marker.replace("scope=smoke", "scope=canonical"), manifest));
  assert.throws(() => validateStaticCorpus(staticRaw + marker.replace("closure_evidence=false", "closure_evidence=true"), manifest));
  assert.throws(() => validateStaticCorpus(staticRaw.replace(STATIC[0] ?? "", "renamed::integration") + marker, manifest));
  const artifact = { reason: "compiler-artifact", manifest_path: "/source/davinci/vize_l3/Cargo.toml", target: { name: "vize_l3", kind: ["lib"], src_path: "/source/davinci/vize_l3/src/lib.rs" }, profile: { test: true }, executable: "/source/target/ci/build/vize_l3/0123456789abcdef/out/vize_l3-0123456789abcdef", filenames: ["/source/target/ci/build/vize_l3/0123456789abcdef/out/vize_l3-0123456789abcdef"], features: COMBINED_FEATURES };
  const cargo = [artifact, { reason: "build-finished", success: true }].map((row) => JSON.stringify(row)).join("\n");
  same(selectL3Binary(cargo, "/source"), artifact.executable, "Cargo binary positive");
  assert.throws(() => selectL3Binary(cargo.replace('"test":true', '"test":false'), "/source"));
  assert.throws(() => selectL3Binary(cargo.replace('"success":true', '"success":false'), "/source"));
  assert.throws(() => selectL3Binary(JSON.stringify(artifact) + "\n" + cargo, "/source"));
  assert.throws(() => selectL3Binary(cargo.replace('"template-queries"', '"other-feature"'), "/source"));
  assert.throws(() => selectL3Binary(cargo.replace("/source/target/ci/build/", "/other/"), "/source"));
  console.log("resident successor validator: 21 additional pure controls passed; no Rust or product execution");
  capturedCargoSelfTest();
}
function capturedCargoSelfTest(): void {
  const fixture = readFileSync(new URL("./fixtures/cargo-1.100-l3-all.jsonl", import.meta.url));
  same(createHash("sha256").update(fixture).digest("hex"), "b2a96fc09371196371323e1eb919a4108a7acf6f8f75438c0fa39a979cc7ba6b", "exact captured Cargo JSON bytes");
  const raw = fixture.toString("utf8"), source = "/home/runner/work/vize/vize/source";
  same(raw.split("\n").length, 3, "two original LF-terminated Cargo records");
  same(selectL3Binary(raw, source), source + "/target/ci/build/vize_l3/4faede838b0285bc/out/vize_l3-4faede838b0285bc", "actual Cargo 1.100 capture positive");
  assert.throws(() => selectL3Binary(raw.replace('"name":"vize_l3"', '"name":"other_crate"'), source));
  assert.throws(() => selectL3Binary(raw.replaceAll("out/vize_l3-4faede838b0285bc", "out/vize_l3-0000000000000000"), source));
  assert.throws(() => selectL3Binary(raw.replaceAll(source + "/target/", "/foreign/target/"), source));
  assert.throws(() => selectL3Binary(raw.replaceAll("build/vize_l3/4faede838b0285bc/out/vize_l3-4faede838b0285bc", "deps/vize_l3-4faede838b0285bc"), source));
  assert.throws(() => selectL3Binary(raw.replace('"filenames":["', '"filenames":["wrong/'), source));
  assert.throws(() => selectL3Binary(raw.replace('vize_l3/Cargo.toml', 'other_crate/Cargo.toml'), source));
  assert.throws(() => selectL3Binary(raw, source + "/../source"));
  assert.throws(() => selectL3Binary(raw, "relative/source"));
  console.log("resident Cargo layout repair: 9 captured-data pure controls passed; no Rust or product execution");
}
export async function validateDirectory(directory: string): Promise<unknown> {
  const load = (name: string) => readFile(resolve(directory, name), "utf8");
  const [query, combined, resident, corpus, manifest, adapter] = await Promise.all([load("l3-query.log"), load("l3-combined.log"), load("resident.log"), load("corpus.log"), readFile(resolve(directory, "corpus.paths0")), load("adapter.jsonl")]);
  const [build, binaryPath, before, after, list, all, statics] = await Promise.all([load("l3-all-build.jsonl"), load("l3-all-binary.path"), load("l3-all-binary.before.sha256"), load("l3-all-binary.after.sha256"), load("l3-all.list.log"), load("l3-all.log"), load("static-hoist.log")]);
  const [sourceFrame, sourceFrameDocs] = await Promise.all([load("l0-source-frame.log"), load("l0-source-frame-doc.log")]);
  validateTests(sourceFrame, SOURCE_FRAME, [], "actual L0 source frames");
  validateSourceFrameDocs(sourceFrameDocs);
  const sourceRoot = resolve(directory, "..");
  same(realpathSync(sourceRoot), sourceRoot, "physical source root is canonical");
  const binary = selectL3Binary(build, sourceRoot);
  same(binaryPath, binary + "\n", "same physical binary path");
  if (!/^[0-9a-f]{64}  \/[^\r\n]+\n$/.test(before)) fail("invalid physical binary SHA256 receipt");
  same(before, after, "same binary before/after list and execution");
  same(before.slice(66, -1), binary, "binary SHA256 path binding");
  if (manifestPaths(manifest).length !== 2148) fail("expected exactly 2148 actual tracked Vue paths");
  const allNames = validateAllL3(list, all), staticCorpus = validateStaticCorpus(statics, manifest);
  validateTests(query, L3, [], "L3 query-only");
  validateTests(combined, L3, [], "L3 combined");
  validateTests(resident, RESIDENT, [CORPUS], "resident");
  return { schema: "vize.resident-correctness-validation.v1", scope: "correctness-only", source: "7cd651198ea073cfa63c8c0c236099d02f00f12f", source_frame_passed: SOURCE_FRAME.length, source_frame_names: SOURCE_FRAME, source_frame_doctests_passed: SOURCE_FRAME_DOCS.length, source_frame_doctest_names: SOURCE_FRAME_DOCS, source_frame_borrow_errors: ["E0502", "E0597"], l3_all_passed: allNames.length, l3_all_names: allNames, static_hoist_passed: 5, static_hoist_corpus: staticCorpus, l3_query_passed: 6, l3_combined_passed: 6, resident_passed: 4, resident_ignored: 1, corpus: validateCorpus(corpus, manifest), adapter_ids: validateAdapter(adapter), measurement_windows: 0 };
}
if (import.meta.url === pathToFileURL(realpathSync(resolve(process.argv[1] ?? ""))).href) {
  const args = process.argv.slice(2);
  if (args.length === 3 && args[0] === "--l3-binary") {
    const jsonPath = args[1], sourceRoot = args[2];
    if (!jsonPath || !sourceRoot) fail("missing Cargo artifact inputs");
    same(realpathSync(sourceRoot), sourceRoot, "physical source root is canonical");
    console.log(selectL3Binary(await readFile(jsonPath, "utf8"), sourceRoot));
  } else {
  if (args.length !== 1) fail("usage: node validator.mts <log-directory|--self-test> or --l3-binary <cargo-jsonl> <source-root>");
  const argument = args[0];
  if (!argument) fail("missing argument");
  if (argument === "--self-test") selfTest();
  else console.log(JSON.stringify(await validateDirectory(argument), null, 2));
  }
}
