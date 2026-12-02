/** Frozen manifest is owning source input, not a discovered or adjusted workload list. */
import { array, boolean, canonical, equal, fields, hash, integer, json, record, relativePath, requireThat, revision, string, strings, unique } from "./guards.mts";
import type { Json } from "./guards.mts";
import { BASELINE, BASELINE_TREE, CANDIDATE, CANDIDATE_TREE, PACKETS, PATCH_SHA256, TARGET, TOOLCHAIN } from "./plan.mts";
import type { Packet, Side } from "./plan.mts";
import { metadataRoots, validateMetadataProjection } from "./metadata.mts";
import type { MetadataRoots } from "./metadata.mts";

export const PROPOSAL_SHA256 = "16aba3f7b552f08f518a31556da182ba5bb336c4c81203e819dddcd3c2fee5f4";
export const PARSER_PATH = "tools/benchmarks/scripts/instruction-counts-lib.mjs";
export const PARSER_SHA256 = "d706aad90a1ab3c26974c7001c8a1bd006258968a858be918f352fde126ab5e3";
export interface FilePin { scope: "B" | "C" | "driver"; path: string; sha256: string; role: "source" | "lock" | "manifest" | "tool" | "harness" | "profile" | "parser" | "metadata" }
export interface Assertion { path: readonly (string | number)[]; equals: Json }
export interface Cell {
  packet: Packet; id: string; repetitions: number; window: "whole-request" | "prepared-compact-lookup"; input: Json; options: Json;
  wire_shape: Json; work_shape: { B: Json; C: Json }; work_assertions: { B: Assertion[]; C: Assertion[] };
  identity_contract: Json;
  acceptance: "required" | "observational-hold";
  acceptance_hold_reason: string | null;
}
export interface Build {
  id: string; packet: Packet; side: Side; instrumented: boolean; manifest_path: string; lock_path: string;
  package: string; target_name: string; features: string[]; artifact_features: string[]; feature_graph: Json;
  target_dir: string; expected_source: string;
  metadata_source: { path: string; sha256: string; roots: MetadataRoots; preparation_only: true; receipt_files: { kind: "stderr" | "status" | "preparation"; path: string; sha256: string }[] };
}
export interface Manifest {
  schema: "vize.l3-owner-perf-manifest.v1"; files: FilePin[]; cells: Cell[]; builds: Build[];
  rustc_sha256: string; cargo_sha256: string; rustc_vv: string; cargo_version: string;
  release_profile: Json; proposal_sha256: string;
}
function packet(value: unknown): Packet {
  requireThat(value === "D" || value === "S" || value === "Q", "packet: D/S/Q required"); return value;
}
function side(value: unknown): Side { requireThat(value === "B" || value === "C", "side: B/C required"); return value; }
function file(value: unknown): FilePin {
  const row = record(value, "file pin"); fields(row, ["scope", "path", "sha256", "role"], "file pin");
  const scope = row.scope, role = row.role;
  requireThat(scope === "B" || scope === "C" || scope === "driver", "file scope");
  requireThat(role === "source" || role === "lock" || role === "manifest" || role === "tool" || role === "harness" || role === "profile" || role === "parser" || role === "metadata", "file role");
  return { scope, path: relativePath(row.path, "file path"), sha256: hash(row.sha256), role };
}
function assertion(value: unknown): Assertion {
  const row = record(value, "work assertion"); fields(row, ["path", "equals"], "work assertion");
  const path = array(row.path).map((part) => typeof part === "string" ? string(part) : integer(part));
  requireThat(path.length > 0, "work assertion must name an actual semantic field");
  return { path, equals: json(row.equals) };
}
function parseCell(value: unknown): Cell {
  const row = record(value, "cell");
  fields(row, ["packet", "id", "repetitions", "window", "input", "options", "wire_shape", "work_shape", "work_assertions", "identity_contract", "acceptance", "acceptance_hold_reason"], "cell");
  const work = record(row.work_shape), assertions = record(row.work_assertions);
  fields(work, ["B", "C"], "work shape sides"); fields(assertions, ["B", "C"], "work assertion sides");
  // Authored IDs include original+warning. IDs never enter shell/guest argv or paths;
  // the separate instruction identity sanitizer and collision law remain authoritative.
  const id = string(row.id); requireThat(/^[A-Za-z0-9._/+-]+$/u.test(id), "unsafe cell id");
  const window = row.window; requireThat(window === "whole-request" || window === "prepared-compact-lookup", "explicit request window required");
  const acceptance = row.acceptance; requireThat(acceptance === "required" || acceptance === "observational-hold", "explicit acceptance scope required");
  const holdReason = row.acceptance_hold_reason === null ? null : string(row.acceptance_hold_reason, "acceptance hold reason");
  requireThat((acceptance === "observational-hold") === (holdReason !== null), "observational hold requires an explicit reason");
  const parsed: Cell = { packet: packet(row.packet), id, repetitions: integer(row.repetitions, "repetitions", 1), window,
    input: json(row.input), options: json(row.options), wire_shape: json(row.wire_shape),
    identity_contract: json(row.identity_contract),
    acceptance, acceptance_hold_reason: holdReason,
    work_shape: { B: json(work.B), C: json(work.C) },
    work_assertions: { B: array(assertions.B).map(assertion), C: array(assertions.C).map(assertion) } };
  requireThat(parsed.work_assertions.B.length > 0 && parsed.work_assertions.C.length > 0, "real work assertions required on both sources");
  validateShapeDescription(parsed.wire_shape);
  for (const source of ["B", "C"]) validateShapeDescription(source === "B" ? parsed.work_shape.B : parsed.work_shape.C);
  return parsed;
}
function build(value: unknown): Build {
  const row = record(value, "build");
  fields(row, ["id", "packet", "side", "instrumented", "manifest_path", "lock_path", "package", "target_name", "features", "artifact_features", "feature_graph", "metadata_source", "target_dir", "expected_source"], "build");
  const source = record(row.metadata_source); fields(source, ["path", "sha256", "roots", "preparation_only", "receipt_files"], "metadata preparation custody"); equal(source.preparation_only, true, "metadata preparation is not runtime");
  const receipts = array(source.receipt_files).map((value): Build["metadata_source"]["receipt_files"][number] => {
    const receipt = record(value); fields(receipt, ["kind", "path", "sha256"], "metadata raw receipt");
    const kind = receipt.kind; requireThat(kind === "stderr" || kind === "status" || kind === "preparation", "metadata receipt kind");
    return { kind, path: relativePath(receipt.path, "metadata receipt path"), sha256: hash(receipt.sha256) };
  });
  equal(receipts.map((item) => item.kind).sort(), ["preparation", "status", "stderr"], "complete raw metadata preparation receipts");
  validateMetadataProjection(row.feature_graph);
  const features = strings(row.features, "features"); unique(features, "features");
  const name = string(row.package), targetName = string(row.target_name), id = string(row.id);
  equal([name, targetName], ["vize_l3_production_profile", "probe"], "actual approved package/binary");
  for (const item of [name, targetName, id]) requireThat(/^[A-Za-z0-9_-]+$/u.test(item), "safe build identity required");
  const targetDir = string(row.target_dir); requireThat(/^\/tmp\/l3-owner-build\/targets\/[A-Za-z0-9_-]+$/u.test(targetDir), "isolated fixed target directory required");
  const result: Build = { id, packet: packet(row.packet), side: side(row.side), instrumented: boolean(row.instrumented),
    manifest_path: relativePath(row.manifest_path, "external manifest variant"), lock_path: relativePath(row.lock_path, "external lock variant"), package: name, target_name: targetName,
    features, artifact_features: strings(row.artifact_features, "artifact features"), feature_graph: json(row.feature_graph), target_dir: targetDir, expected_source: revision(row.expected_source),
    metadata_source: { path: relativePath(source.path, "raw metadata source"), sha256: hash(source.sha256), roots: metadataRoots(source.roots), preparation_only: true, receipt_files: receipts } };
  equal(result.expected_source, result.side === "B" ? BASELINE : CANDIDATE, "build source");
  requireThat(features.includes("candidate-api") !== features.includes("baseline-api"), "one closed API adapter feature required");
  requireThat(features.includes(result.side === "B" ? "baseline-api" : "candidate-api"), "API adapter source differs");
  requireThat(features.includes("davinci_harness/instruction-counts") === result.instrumented, "actual instruction feature selection differs");
  requireThat(!features.some((feature) => /(?:legacy-differential|static-hoist|client-server-decisions|all-features)/u.test(feature)), "unapproved compiler route/features");
  const required = result.packet === "D" ? "direct" : result.packet === "S" ? "shipping" : "queries";
  requireThat(result.artifact_features.includes(required) && ["direct", "shipping", "queries"].filter((feature) => result.artifact_features.includes(feature)).length === 1, "ordinary packet feature isolation required");
  requireThat(result.artifact_features.includes("query-reference") === (result.packet === "Q" && result.side === "C"), "old reference may activate only in candidate Q recipe");
  return result;
}
export function parseManifest(value: unknown): Manifest {
  const row = record(value, "manifest");
  fields(row, ["schema", "baseline", "baseline_tree", "candidate", "candidate_tree", "patch_sha256", "proposal_sha256", "target", "toolchain", "files", "cells", "builds", "rustc_sha256", "cargo_sha256", "rustc_vv", "cargo_version", "release_profile"], "manifest");
  equal([row.schema, row.baseline, row.baseline_tree, row.candidate, row.candidate_tree, row.patch_sha256, row.proposal_sha256, row.target, row.toolchain],
    ["vize.l3-owner-perf-manifest.v1", BASELINE, BASELINE_TREE, CANDIDATE, CANDIDATE_TREE, PATCH_SHA256, PROPOSAL_SHA256, TARGET, TOOLCHAIN], "frozen source methodology");
  const files = array(row.files).map(file), cells = array(row.cells).map(parseCell), builds = array(row.builds).map(build);
  unique(files.map((pin) => `${pin.scope}/${pin.path}`), "file pins"); unique(cells.map((cell) => cell.id), "cell ids"); unique(builds.map((recipe) => recipe.id), "build ids"); unique(builds.map((recipe) => recipe.target_dir), "target directories");
  unique(cells.map((cell) => `${cell.packet.toLowerCase()}_${cell.id.replaceAll(/[^a-z0-9]/gu, "_")}`), "actual instruction ids");
  equal(PACKETS.map((name) => cells.filter((cell) => cell.packet === name).length), [12, 20, 50], "D12/S20/Q50 exact cells");
  equal(cells.map((cell) => cell.packet), [...Array.from({ length: 12 }, () => "D"), ...Array.from({ length: 20 }, () => "S"), ...Array.from({ length: 50 }, () => "Q")], "fixed packet/cell order");
  requireThat(builds.length === 12, "12 independent packet/source/native-instruction builds required");
  for (const name of PACKETS) for (const source of ["B", "C"]) {
    const recipes = builds.filter((recipe) => recipe.packet === name && recipe.side === source);
    requireThat(recipes.length === 2 && recipes.filter((recipe) => recipe.instrumented).length === 1, "build recipe coverage");
    const native = recipes.find((recipe) => !recipe.instrumented), instructions = recipes.find((recipe) => recipe.instrumented);
    requireThat(native !== undefined && instructions !== undefined, "native/instruction build pair absent");
    equal(instructions.features, [...native.features, "davinci_harness/instruction-counts"], "instruction build may add only harness feature");
  }
  for (const source of ["B", "C"]) {
    requireThat(files.filter((pin) => pin.scope === source && pin.role === "lock").length === 5, "all five tracked source lockfiles required");
    requireThat(files.some((pin) => pin.scope === source && pin.role === "profile" && pin.path === "Cargo.toml"), "owning release profile bytes required");
    requireThat(files.some((pin) => pin.scope === source && pin.role === "parser" && pin.path === PARSER_PATH && pin.sha256 === PARSER_SHA256), "actual repository parser pin required");
    requireThat(files.some((pin) => pin.scope === source && pin.role === "harness"), "actual harness source inventory required");
    requireThat(files.some((pin) => pin.scope === source && pin.role === "source" && pin.path === "crates/vize_maestro/src/source_project/template.rs"), "exclusive SourceSnapshot request owner source pin required");
  }
  requireThat(files.some((pin) => pin.scope === "driver" && pin.role === "lock") && files.some((pin) => pin.scope === "driver" && pin.role === "manifest"), "external lock/manifest pins required");
  for (const recipe of builds) {
    requireThat(files.some((pin) => pin.scope === "driver" && pin.role === "manifest" && pin.path === recipe.manifest_path), "actual manifest variant must be pinned");
    requireThat(files.some((pin) => pin.scope === "driver" && pin.role === "lock" && pin.path === recipe.lock_path), "actual lock variant must be pinned");
    requireThat(files.some((pin) => pin.scope === "driver" && pin.role === "metadata" && pin.path === recipe.metadata_source.path && pin.sha256 === recipe.metadata_source.sha256), "raw preparation metadata must be frozen");
    for (const receipt of recipe.metadata_source.receipt_files) requireThat(files.some((pin) => pin.scope === "driver" && pin.role === "metadata" && pin.path === receipt.path && pin.sha256 === receipt.sha256), "metadata status/stderr/preparation must be frozen");
  }
  equal(row.release_profile, { opt_level: "3", lto: "fat", codegen_units: 1, panic: "unwind", debug: false, overflow_checks: false, incremental: false }, "actual release profile contract");
  return { schema: "vize.l3-owner-perf-manifest.v1", files, cells, builds, proposal_sha256: PROPOSAL_SHA256,
    rustc_sha256: hash(row.rustc_sha256, "rustc_sha256"), cargo_sha256: hash(row.cargo_sha256, "cargo_sha256"), rustc_vv: string(row.rustc_vv, "rustc_vv"), cargo_version: string(row.cargo_version, "cargo_version"), release_profile: json(row.release_profile) };
}

// Shapes make field completeness reviewable instead of accepting matching partial digests.
// object=closed named fields; map=authored dynamic keys; tuple preserves authored positions.
export function validateShapeDescription(shape: unknown): void {
  let visits = 0;
  function check(shape: unknown, defs: Record<string, unknown>, depth: number): void {
    requireThat(++visits <= 2_000_000 && depth <= 512, "shape description bounds exceeded");
    const row = record(shape, "shape"), kind = string(row.kind, "shape kind");
    if (kind === "definitions") {
      fields(row, ["kind", "defs", "root"], "definitions shape"); const own = record(row.defs);
      for (const name of Object.keys(own)) requireThat(/^[A-Za-z][A-Za-z0-9_]*$/u.test(name) && !Object.hasOwn(defs, name), "invalid/shadowed shape definition");
      const scope = { ...defs, ...own }; Object.values(own).forEach((item) => check(item, scope, depth + 1)); check(row.root, scope, depth + 1); return;
    }
    if (kind === "ref") { fields(row, ["kind", "name"], "shape ref"); requireThat(Object.hasOwn(defs, string(row.name)), "unknown shape ref"); return; }
    if (["string", "integer", "unsigned", "boolean", "null"].includes(kind)) { fields(row, ["kind"], "scalar shape"); return; }
    if (kind === "literal") { fields(row, ["kind", "value"], "literal shape"); json(row.value); return; }
    if (kind === "enum") {
      fields(row, ["kind", "values"], "enum shape"); const values = array(row.values);
      requireThat(values.length > 0 && values.every((item) => item === null || typeof item !== "object"), "nonempty primitive enum required"); unique(values.map((item) => canonical(item)), "enum values"); return;
    }
    if (kind === "array" || kind === "map" || kind === "nullable") { fields(row, ["kind", "item"], "container shape"); check(row.item, defs, depth + 1); return; }
    if (kind === "tuple") { fields(row, ["kind", "items"], "tuple shape"); array(row.items).forEach((item) => check(item, defs, depth + 1)); return; }
    if (kind === "object") { fields(row, ["kind", "fields"], "object shape"); Object.values(record(row.fields)).forEach((item) => check(item, defs, depth + 1)); return; }
    if (kind === "variant") {
      fields(row, ["kind", "tag", "variants"], "variant shape"); string(row.tag); const variants = record(row.variants);
      requireThat(Object.keys(variants).length > 0, "empty variants"); Object.values(variants).forEach((item) => check(item, defs, depth + 1)); return;
    }
    throw new Error(`unknown shape ${kind}`);
  }
  check(shape, {}, 0);
}
export function validateShape(value: unknown, shape: unknown, where: string): void {
  let visits = 0;
  function check(value: unknown, shape: unknown, where: string, defs: Record<string, unknown>, depth: number, aliases: ReadonlySet<string>): void {
    requireThat(++visits <= 2_000_000 && depth <= 512, `${where}: shape value bounds exceeded`);
    const row = record(shape), kind = row.kind;
    if (kind === "definitions") { check(value, row.root, where, { ...defs, ...record(row.defs) }, depth + 1, aliases); return; }
    if (kind === "ref") {
      const name = string(row.name); requireThat(Object.hasOwn(defs, name) && !aliases.has(name), `${where}: unknown/nonproductive shape ref cycle`);
      check(value, defs[name], where, defs, depth + 1, new Set([...aliases, name])); return;
    }
    if (kind === "variant") {
      const valueRow = record(value, where), tag = string(valueRow[string(row.tag)]), variants = record(row.variants);
      requireThat(Object.hasOwn(variants, tag), `${where}: unknown variant`); check(value, variants[tag], where, defs, depth + 1, aliases); return;
    }
    if (kind === "literal") { equal(value, row.value, where); return; }
    if (kind === "enum") { requireThat(array(row.values).some((item) => canonical(item) === canonical(value)), `${where}: unknown enum value`); return; }
    if (kind === "string") { string(value, where, true); return; }
    if (kind === "integer") { const n = value; requireThat(typeof n === "number" && Number.isSafeInteger(n), `${where}: signed integer required`); return; }
    if (kind === "unsigned") { integer(value, where); return; }
    if (kind === "boolean") { boolean(value, where); return; }
    if (kind === "null") { equal(value, null, where); return; }
    if (kind === "nullable") { if (value !== null) check(value, row.item, where, defs, depth + 1, aliases); return; }
    const child = (item: unknown, shape: unknown, path: string) => check(item, shape, path, defs, depth + 1, new Set());
    if (kind === "array") { array(value, where).forEach((item, index) => child(item, row.item, `${where}[${index}]`)); return; }
    if (kind === "tuple") {
      const values = array(value, where), shapes = array(row.items); requireThat(values.length === shapes.length, `${where}: tuple length differs`);
      values.forEach((item, index) => child(item, shapes[index], `${where}[${index}]`)); return;
    }
    if (kind === "object" || kind === "map") {
      const values = record(value, where), shapes = kind === "object" ? record(row.fields) : {};
      if (kind === "object") fields(values, Object.keys(shapes), where);
      for (const key of Object.keys(values)) child(values[key], kind === "object" ? shapes[key] : row.item, `${where}.${key}`);
      return;
    }
    throw new Error(`${where}: invalid shape`);
  }
  check(value, shape, where, {}, 0, new Set());
}
export function validateAssertions(value: unknown, assertions: readonly Assertion[], where: string): void {
  for (const assertion of assertions) {
    let selected: unknown = value;
    for (const part of assertion.path) selected = typeof part === "number" ? array(selected, where)[part] : record(selected, where)[part];
    equal(selected, assertion.equals, `${where} ${assertion.path.join("/")}`);
  }
}
