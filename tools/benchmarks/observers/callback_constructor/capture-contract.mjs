import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { SOURCE, HOOKS, TRAVERSALS, ALLOWED, ARTIFACTS, registry, instances, isBatch, corrected, keys, integer, validateRaw, bucketsForHooks } from "./catalog.mjs";

const approved = new WeakSet();
const bytes = (value) => { assert(typeof value === "string" || Buffer.isBuffer(value)); return Buffer.from(value); };
const json = (value) => JSON.parse(bytes(value).toString("utf8"));
const hash = (value) => createHash("sha256").update(bytes(value)).digest("hex");
const eventKey = ({ hook, owner, start, end }) => JSON.stringify([hook, owner, start, end]);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const freeze = (value) => { if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
export function summarize(events) {
  let checksum = 0;
  for (const event of events) for (const word of [event.rule, HOOKS.indexOf(event.hook), event.owner, event.start, event.end]) checksum = Math.imul(checksum ^ word, 16_777_619) >>> 0;
  return { count: events.length, checksum };
}
export function hookCounts(events) { return HOOKS.map((hook) => events.filter((event) => event.hook === hook).length); }
export function validateSummary(value) { keys(value, "count checksum"); integer(value.count); integer(value.checksum); assert(value.checksum <= 0xffff_ffff); }
function events(value, maxId) {
  assert(Array.isArray(value));
  const source = Buffer.from(SOURCE);
  const boundary = (n) => n === source.length || (source[n] & 0xc0) !== 0x80;
  for (const event of value) {
    keys(event, "rule hook owner start end");
    integer(event.rule); assert(event.rule <= maxId);
    assert(HOOKS.includes(event.hook));
    for (const key of ["owner", "start", "end"]) { integer(event[key]); assert(event[key] <= source.length && boundary(event[key])); }
    assert(event.start <= event.end);
    if (event.hook === "document") assert.deepEqual([event.owner, event.start, event.end], [0, 0, 0]);
  }
  return value;
}
export function referencePacket(individual, declaredRegistry) {
  const full = individual[0][1];
  const groups = [];
  for (const event of full) {
    const group = event.hook === "binding" ? groups.findLast((group) => group[0].hook === "element" && group[0].owner === event.owner) : null;
    if (group) group.push(event); else groups.push([event]);
  }
  const admitted = new Map(individual.map(([mode, trace]) => [mode, new Set(trace.map(eventKey))]));
  const result = [];
  for (const group of groups) for (const [id, , mode] of declaredRegistry) for (const event of group) if (admitted.get(mode).has(eventKey(event))) result.push({ ...event, rule: id });
  return result;
}
function witness(value, variant, plan, status, reference, actual) {
  keys(value, "schema command case_id pointer_bits executable plan status parity parser_clean hook_order expected observed expected_hook_counts observed_hook_counts repeat_matches");
  assert.equal(value.schema, 1); assert.equal(value.command, "capture");
  assert.equal(value.case_id, plan.case.id); assert.equal(value.pointer_bits, variant.bits);
  assert.equal(value.executable, variant.executable); assert.deepEqual(value.plan, plan);
  assert.equal(value.status, status); assert.equal(value.parity, status === "complete");
  assert.equal(value.parser_clean, true); assert.equal(value.repeat_matches, true);
  assert.deepEqual(value.hook_order, HOOKS);
  validateSummary(value.expected); validateSummary(value.observed);
  assert.deepEqual(value.expected, summarize(reference)); assert.deepEqual(value.observed, summarize(actual));
  assert.deepEqual(value.expected_hook_counts, hookCounts(reference)); assert.deepEqual(value.observed_hook_counts, hookCounts(actual));
  assert.equal(reference.length === 0, plan.entries === 0);
}
export function validateCapture(raw, artifacts, variant, plan) {
  keys(artifacts, ARTIFACTS.join(" "));
  assert.deepEqual(bytes(artifacts["source.txt"]), Buffer.from(SOURCE));
  const individual = json(artifacts["individual.packet"]);
  assert(Array.isArray(individual) && individual.length === TRAVERSALS.length);
  for (const [index, mode] of TRAVERSALS.entries()) {
    const row = individual[index]; assert(Array.isArray(row) && row.length === 2);
    assert.equal(row[0], mode); events(row[1], 0);
    assert(row[1].every((event) => event.rule === 0));
  }
  const full = individual[0][1];
  for (const hook of HOOKS) assert(full.some((event) => event.hook === hook), `missing positive ${hook}`);
  assert.equal(full.filter((event) => event.hook === "document").length, 1);
  for (const [mode, trace] of individual) assert.deepEqual(trace, full.filter((event) => ALLOWED[mode].includes(event.hook)), `ordinary ${mode} changed admission/order`);
  const declaredRegistry = registry(plan);
  assert.deepEqual(json(artifacts["registry.json"]), declaredRegistry);
  const bucketLengths = [0, 0, 0, 0, 0, 0];
  const observed = new Map(individual.map(([mode, trace]) => [mode, bucketsForHooks(trace.map((event) => event.hook))]));
  for (const [, , mode] of declaredRegistry) observed.get(mode).forEach((n, index) => { bucketLengths[index] += n; });
  assert.deepEqual(bucketLengths, plan.bucket_lengths);
  const reference = events(json(artifacts["reference.packet"]), plan.unique_instances - 1);
  assert.deepEqual(reference, referencePacket(individual, declaredRegistry), "full independent reference changed");
  const actual = events(json(artifacts["cold.packet"]), plan.unique_instances - 1);
  const repeat = events(json(artifacts["repeat.packet"]), plan.unique_instances - 1);
  assert.deepEqual(actual, repeat); assert.deepEqual(bytes(artifacts["cold.packet"]), bytes(artifacts["repeat.packet"]));
  const legacy = variant.role === "base" && corrected(plan);
  const modes = instances(plan);
  const required = legacy ? reference.filter((event) => !(event.hook === "element" && isBatch(modes[event.rule]))) : reference;
  assert.deepEqual(actual, required, "only exact original Batch element omissions are classified");
  if (legacy) assert(!same(actual, reference), "known old hole must be witnessed, not called green");
  const status = legacy ? "legacy-missing-batch-elements" : "complete";
  const statusCode = legacy ? 2 : 0;
  const value = validateRaw(raw, statusCode);
  assert.deepEqual(value, json(artifacts["witness.json"]));
  witness(value, variant, plan, status, reference, actual);
  const result = freeze({ variant_id: variant.id, source_sha: variant.sha, role: variant.role, arch: variant.arch, mode: variant.mode, case_id: plan.case.id, witness: value, expected_exit: statusCode, functional_pass: !legacy, known_baseline_failure: legacy, hashes: Object.fromEntries(ARTIFACTS.map((name) => [name, hash(artifacts[name])])) });
  approved.add(result); return result;
}
export function assertCapture(value, variant, plan) {
  assert(approved.has(value), "full named capture artifacts must be validated first");
  for (const [key, expected] of Object.entries({ variant_id: variant.id, source_sha: variant.sha, role: variant.role, arch: variant.arch, mode: variant.mode, case_id: plan.case.id })) assert.equal(value[key], expected);
  assert.deepEqual(value.witness.plan, plan);
  return value;
}
export function validateCapturePair(base, head) {
  assert(approved.has(base) && approved.has(head)); assert.equal(base.role, "base"); assert.equal(head.role, "head");
  for (const name of ["case_id", "arch", "mode"]) assert.equal(base[name], head[name]);
  for (const file of ["source.txt", "individual.packet", "registry.json", "reference.packet"]) assert.equal(base.hashes[file], head.hashes[file], `same-work source/registry/full-reference mismatch: ${file}`);
  assert.deepEqual(base.witness.plan, head.witness.plan);
  return { construct: true, callbacks: !corrected(base.witness.plan), baseline_functional_pass: base.functional_pass, candidate_functional_pass: head.functional_pass };
}
