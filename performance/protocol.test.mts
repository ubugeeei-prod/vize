import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { array, get, parse, record, sha256 } from "../tools/guards.mts";
import { parseManifest } from "../tools/manifest.mts";
import { A8_MANIFEST, parsePerformanceProtocol } from "./protocol.mts";

const directory = fileURLToPath(new URL(".", import.meta.url));
const manifestBytes = readFileSync(`${directory}../source-preparation/executable-manifest.json`);
const manifest = parseManifest(parse(manifestBytes.toString("utf8")));
const raw = readFileSync(`${directory}protocol.json`, "utf8");
function edited(change: (row: Record<string, unknown>) => void): unknown {
  const value = record(parse(raw)); change(value); return value;
}

test("actual a8 full82 protocol binds all12 image identities and all10 Host holds without runtime authority", () => {
  assert.equal(sha256(manifestBytes), A8_MANIFEST);
  const result = parsePerformanceProtocol(parse(raw), manifest);
  assert.equal(result.images.length, 12); assert.equal(result.artifacts.length, 6);
  assert.equal(result.host_scope_holds.length, 10); assert.equal(result.images.reduce((sum, image) => sum + image.bytes, 0), 207_116_232);
});
test("source proof cannot be replaced by a previous run, product revision, tool closure or runtime boolean", () => {
  for (const change of [
    (row: Record<string, unknown>) => { record(row.a8).run = 46999262386; },
    (row: Record<string, unknown>) => { record(record(row.sources).C).commit = "0".repeat(40); },
    (row: Record<string, unknown>) => { row.manifest_sha256 = "0".repeat(64); },
    (row: Record<string, unknown>) => { row.tools_sha256 = "0".repeat(64); },
    (row: Record<string, unknown>) => { row.runtime_authorization = true; },
  ]) assert.throws(() => parsePerformanceProtocol(edited(change), manifest), /differs/u);
});
test("images require complete manifest order, actual owner, bounded counts and exact fixed destinations", () => {
  for (const change of [
    (row: Record<string, unknown>) => { array(row.images).reverse(); },
    (row: Record<string, unknown>) => { array(row.images).pop(); },
    (row: Record<string, unknown>) => { record(get(array(row.images), 0, "image")).source = "0".repeat(40); },
    (row: Record<string, unknown>) => { record(get(array(row.images), 0, "image")).relative_path = "../probe"; },
    (row: Record<string, unknown>) => { record(get(array(row.images), 0, "image")).artifact_id = 1; },
    (row: Record<string, unknown>) => { record(get(array(row.images), 0, "image")).header64_hex = "0".repeat(128); },
  ]) assert.throws(() => parsePerformanceProtocol(edited(change), manifest));
});
test("archives cannot come from another lane/run/head or become unbounded", () => {
  for (const field of ["id", "name", "run", "workflow_head", "bytes"]) {
    const value = edited((row) => {
      const artifact = record(get(array(row.artifacts), 0, "archive"));
      artifact[field] = field === "id" ? 1 : field === "bytes" ? 101 * 1024 * 1024 : field === "run" ? 46999262386 : "foreign";
    });
    assert.throws(() => parsePerformanceProtocol(value, manifest));
  }
});
test("schedule, no-offset decision rules, measurement windows, deadlines and caps are closed", () => {
  for (const change of [
    (row: Record<string, unknown>) => { record(row.schedule).processes = 407; },
    (row: Record<string, unknown>) => { record(row.statistics).offsets = "AA-subtraction"; },
    (row: Record<string, unknown>) => { record(row.statistics).BC_upper_rank = 24; },
    (row: Record<string, unknown>) => { record(row.windows).time = "return-only"; },
    (row: Record<string, unknown>) => { record(row.deadlines).controller_ms = 9_000_001; },
    (row: Record<string, unknown>) => { record(row.capture).kill_signal = "SIGTERM"; },
    (row: Record<string, unknown>) => { record(row.host).selection = "fastest-observed"; },
  ]) assert.throws(() => parsePerformanceProtocol(edited(change), manifest), /differs/u);
});
test("Host holds and scope-limited acceptance cannot disappear after good metrics", () => {
  assert.throws(() => parsePerformanceProtocol(edited((row) => { row.host_scope_holds = []; }), manifest), /Host migration/u);
  assert.throws(() => parsePerformanceProtocol(edited((row) => { record(row.gates).host_migration_credit = true; }), manifest), /authority holds/u);
  assert.throws(() => parsePerformanceProtocol(edited((row) => { row.unknown = true; }), manifest), /missing\/unknown/u);
});
test("the original parser cannot import an unpinned or changed transitive module", () => {
  assert.throws(() => parsePerformanceProtocol(edited((row) => { array(row.parser_closure).pop(); }), manifest), /parser import closure/u);
  assert.throws(() => parsePerformanceProtocol(edited((row) => { record(get(array(row.parser_closure), 1, "dependency")).sha256 = "0".repeat(64); }), manifest), /parser import closure/u);
});
