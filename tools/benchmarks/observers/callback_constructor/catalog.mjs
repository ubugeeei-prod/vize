import assert from "node:assert/strict";

export const SOURCE_BASE = "e162e62f19841610572650d6ef321c13e7b26bbd";
export const EXAMPLE = "callback_constructor_observer";
export const OVERLAY = `crates/vize_patina/examples/${EXAMPLE}.rs`;
export const PAIRS = 31;
export const MEMORY_PAIRS = 3;
export const OPERATIONS = ["construct", "callbacks"];
export const ARCHES = ["x86_64", "i686"];
export const MODES = ["normal", "instrumented"];
export const ROLES = ["base", "head"];
export const TARGETS = { x86_64: { triple: "x86_64-unknown-linux-gnu", bits: 64, machine: 62 }, i686: { triple: "i686-unknown-linux-gnu", bits: 32, machine: 3 } };
export const SOURCE = "<div id='雪😀' v-probe='value'>雪😀{{ expr }}<template v-if='ok'></template><template v-else></template><i v-for='item in items'></i></div>";
export const HOOKS = ["document", "element", "attributes", "binding", "directive", "text", "interpolation", "conditional", "list", "exit"];
export const TRAVERSALS = ["full", "elements", "elements-and-text", "elements-and-interpolations", "elements-and-directives", "bindings", "directives", "attributes-and-lists", "batch", "batch-with-conditionals", "document"];
const SHORT = { "elements-and-text": "elements-text", "elements-and-interpolations": "elements-interpolations", "elements-and-directives": "elements-directives", "attributes-and-lists": "attributes-lists", "batch-with-conditionals": "batch-conditionals" };
export const ALLOWED = {
  full: HOOKS,
  elements: ["document", "element"],
  "elements-and-text": ["document", "element", "text", "exit"],
  "elements-and-interpolations": ["document", "element", "interpolation"],
  "elements-and-directives": ["document", "element", "directive"],
  bindings: ["document", "binding"], directives: ["document", "directive"],
  "attributes-and-lists": ["document", "attributes", "list"],
  batch: HOOKS.filter((hook) => !["binding", "conditional"].includes(hook)),
  "batch-with-conditionals": HOOKS.filter((hook) => hook !== "binding"), document: ["document"],
};
export const ARTIFACTS = ["source.txt", "individual.packet", "registry.json", "reference.packet", "cold.packet", "repeat.packet", "witness.json"];
export const FROZEN_OVERLAY = {
  "main.rs": "639a545af04c839016252519775bdb3ada4be1cb389d9285a0820954ade45113",
  "callback_constructor_observer/catalog.rs": "587eca8c28d3c44162888ce2d88edf822300c53e04074bb87d5628b757d6c52b",
  "callback_constructor_observer/probe.rs": "c8ab5b7e77c9303a2d89568ae975cc2d7e22a28883e6cef35ecf748dd76272d5",
  "callback_constructor_observer/trace.rs": "83c3c1be198664466badeb17e1f08d7b96e32febd9936333b8fcb09487802865",
  "callback_constructor_observer/traffic.rs": "b7ff1199f84e732f725ca65168db92f3653c975c9c83ef53c4ac7e812da5eb14",
};
export function keys(value, expected) {
  assert(value && typeof value === "object" && !Array.isArray(value));
  assert.deepEqual(Object.keys(value).sort(), expected.split(" ").sort());
}
export function integer(value, minimum = 0) { assert(Number.isSafeInteger(value) && value >= minimum); return value; }
export const corrected = (plan) => plan.functional_correction_modes.length > 0;
export const isBatch = (mode) => ["batch", "batch-with-conditionals"].includes(mode);
export function instances(plan) { return plan.case.groups.flatMap(({ mode, count }) => Array(count).fill(mode)); }
export function registry(plan) {
  const ids = Array.from({ length: plan.unique_instances }, (_, i) => i).reverse();
  ids.push(...Array(plan.case.repeat_first_instance).fill(ids[0]));
  const modes = instances(plan);
  return ids.map((id) => [id, id % 5, modes[id]]);
}
export function bucketsForHooks(hooks) {
  return [["element", "binding"], ["attributes", "list"], ["text", "exit"], ["interpolation"], ["directive"], ["conditional"]]
    .map((group) => Number(group.some((hook) => hooks.includes(hook))));
}
export function catalog() {
  const cases = [];
  const add = (id, groups, repeats = 0, flags = false) => {
    const entries = groups.reduce((sum, [, count]) => sum + count, repeats);
    const item = { id, groups: groups.map(([mode, count]) => ({ mode, count })), repeat_first_instance: repeats, original_element: flags, original_listener: flags, warmups: 3, construct_iterations: entries > 10_000 ? 16 : 512, callback_iterations: entries > 10_000 ? 2 : 64 };
    const plan = { case: item, entries, unique_instances: entries - repeats, duplicate_instances: repeats, rank_modulus: 5, slice_order: "reverse-instance-order-then-repeat-first", bucket_lengths: [0, 0, 0, 0, 0, 0], first_five_ends: [], total_memberships: 0, functional_correction_modes: [...new Set(groups.filter(([mode]) => isBatch(mode)).map(([mode]) => SHORT[mode] ?? mode))].sort() };
    for (const [, , mode] of registry(plan)) bucketsForHooks(ALLOWED[mode]).forEach((n, i) => { plan.bucket_lengths[i] += n; });
    let cumulative = 0;
    plan.first_five_ends = plan.bucket_lengths.slice(0, 5).map((n) => (cumulative += n));
    plan.total_memberships = plan.bucket_lengths.reduce((a, b) => a + b, 0);
    cases.push(plan);
  };
  add("empty", []); add("document-17", [["document", 17]]); add("full-1", [["full", 1]]);
  for (const mode of TRAVERSALS) add(`traversal-${SHORT[mode] ?? mode}-17`, [[mode, 17]]);
  for (let extra = 1; extra <= 3; extra++) add(`memberships-${102 + extra}`, [["full", 17], ["directives", extra]]);
  add("e64-d50", [["elements", 64], ["directives", 50]]);
  add("all-traversals-duplicates", TRAVERSALS.map((mode) => [mode, 2]), 2);
  add("flags-memberships-104", [["full", 17], ["directives", 2]], 0, true);
  add("full-10923-total-wide-only", [["full", 10_923]]);
  add("full-13108-boundary-wide", [["full", 13_108]]);
  add("elements-65536-boundary-wide", [["elements", 65_536]]);
  add("mixed-boundary-wide", [["elements", 32_768], ["directives", 32_768], ["attributes-and-lists", 9], ["elements-and-text", 9], ["elements-and-interpolations", 9], ["full", 3]]);
  assert.equal(cases.length, 24);
  assert.equal(new Set(cases.map((p) => p.case.id)).size, 24);
  return cases;
}
export const CASE_COUNT = 24;
export function parseReply(stdout) {
  assert.equal(typeof stdout, "string");
  assert.match(stdout, /^[^\r\n]+\r?\n$/u, "one JSON line required");
  return JSON.parse(stdout);
}
export function validateRaw(raw, status = 0) {
  keys(raw, "stdout stderr status signal");
  assert.equal(raw.stderr, ""); assert.equal(raw.signal, null); assert.equal(raw.status, status);
  return parseReply(raw.stdout);
}
// Expected tables cannot be reordered or rewritten by a consumer of helpers.
for (const value of [OPERATIONS, ARCHES, MODES, ROLES, HOOKS, TRAVERSALS, ARTIFACTS, FROZEN_OVERLAY, ...Object.values(TARGETS), TARGETS, ...Object.values(ALLOWED), ALLOWED]) Object.freeze(value);
