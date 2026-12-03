// Correctness only: node this.mts <log-directory>, or --self-test (no Rust/processes).
// Required files: l3-query.log, l3-combined.log, resident.log, corpus.log,
// corpus.paths0 (the actual tracked Vue NUL manifest), adapter.jsonl.
import { readFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const SCHEMA = "vize.resident-static-ab.v1";
const PREFIX = "decision::template_queries::";
const L3 = [
  "publication::tests::every_description_preserves_the_original_bytes_and_uses_static_storage",
  "tests::depth::deep_external_queries_keep_the_original_small_stack_boundary",
  "tests::empty_and_root_leaf_queries_do_not_invent_owner_rows",
  "tests::host_empty_arms_keep_the_original_ids_and_enclosing_depth",
  "tests::jsx_control_and_child_value_keep_the_original_decisions_and_ids",
  "tests::original_query_rows_remarks_and_provenance_keep_the_same_public_values",
].map((name) => PREFIX + name);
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

export function validateTests(raw: string, passed: string[], ignored: string[], label: string): void {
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
}

export function validateCorpus(raw: string, manifest: Buffer): Record<string, number> {
  if (manifest.length === 0 || manifest[manifest.length - 1] !== 0) fail("corpus manifest must be NUL terminated");
  const decoded = manifest.toString("utf8");
  if (!Buffer.from(decoded).equals(manifest)) fail("corpus paths must be UTF-8");
  const paths = decoded.slice(0, -1).split("\0");
  if (paths.some((path) => !path.endsWith(".vue") || path.startsWith("/") || path.split("/").includes("..")) || new Set(paths).size !== paths.length) fail("invalid/duplicate corpus path");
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

export function validateAdapter(raw: string): string[] {
  const lines = raw.trimEnd().split(/\r?\n/);
  if (lines.length !== 15 || lines.some((line) => line.length === 0)) fail("adapter must emit exactly one header and fourteen cells");
  const header = object(parsed(lines[0] ?? ""), ["schema", "type", "mode", "allocator", "cells", "time_repetitions", "measurement_windows"], "header");
  same(header, { schema: SCHEMA, type: "process", mode: "validate", allocator: "CountingAllocator<System>", cells: 14, time_repetitions: 256, measurement_windows: 0 }, "header");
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
  const header = { schema: SCHEMA, type: "process", mode: "validate", allocator: "CountingAllocator<System>", cells: 14, time_repetitions: 256, measurement_windows: 0 };
  const rows = ["small", "width64"].flatMap((fixture) => SCENES.map((scene, index) => ({ schema: SCHEMA, type: "cell", id: `${fixture}/${scene}`, mode: "validate", window: "none", repetitions: 1, public_read_calls_per_request: CALLS[index], elapsed_ns: null, alloc_calls: null, peak_bytes_over_start: null, live_bytes_over_start: null, instruction_id: null, fingerprint_hex: Buffer.from('(["(TemplateReport { fixture-only })"], [])').toString("hex"), work: { provenance: "separate-untimed-public-PassObserver-replay", actual_replay_read_calls: CALLS[index], group_entries: GROUPS[index], group_exits: GROUPS[index], pass_entries: 2 * (GROUPS[index] ?? -1), pass_exits: 2 * (GROUPS[index] ?? -1) }, wire_source: "returned-report-and-observer-replay" })));
  const stdout = [header, ...rows].map((row) => JSON.stringify(row)).join("\n");
  same(validateAdapter(stdout).length, 14, "positive adapter");
  assert.throws(() => validateAdapter(stdout.replace('"measurement_windows":0', '"measurement_windows":1')));
  assert.throws(() => validateAdapter(stdout.replace('"alloc_calls":null', '"alloc_calls":0')));
  assert.throws(() => validateAdapter(stdout.replace('"small/fresh-document"', '"small/same-arc"')));
  assert.throws(() => validateAdapter(stdout + "\n{}"));
  console.log("resident correctness validator: 12 pure controls passed; no Rust or product execution");
}
export async function validateDirectory(directory: string): Promise<unknown> {
  const load = (name: string) => readFile(resolve(directory, name), "utf8");
  const [query, combined, resident, corpus, manifest, adapter] = await Promise.all([load("l3-query.log"), load("l3-combined.log"), load("resident.log"), load("corpus.log"), readFile(resolve(directory, "corpus.paths0")), load("adapter.jsonl")]);
  validateTests(query, L3, [], "L3 query-only");
  validateTests(combined, L3, [], "L3 combined");
  validateTests(resident, RESIDENT, [CORPUS], "resident");
  return { schema: "vize.resident-correctness-validation.v1", scope: "correctness-only", source: "ad19d23f2d0f7d1b85e9820e1c589fb3c2399d6d", l3_query_passed: 6, l3_combined_passed: 6, resident_passed: 4, resident_ignored: 1, corpus: validateCorpus(corpus, manifest), adapter_ids: validateAdapter(adapter), measurement_windows: 0 };
}
if (import.meta.url === pathToFileURL(realpathSync(resolve(process.argv[1] ?? ""))).href) {
  const args = process.argv.slice(2);
  if (args.length !== 1) fail("usage: node validator.mts <log-directory|--self-test>");
  const argument = args[0];
  if (!argument) fail("missing argument");
  if (argument === "--self-test") selfTest();
  else console.log(JSON.stringify(await validateDirectory(argument), null, 2));
}
