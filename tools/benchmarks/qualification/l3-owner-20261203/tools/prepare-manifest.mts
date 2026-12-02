/** File-only source-preparation merger. It never launches Cargo, Rust or measurements. */
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { array, equal, fields, hash, json, parse, record, relativePath, requireThat, sha256, string, strings, unique } from "./guards.mts";
import type { Json } from "./guards.mts";
import { BASELINE, CANDIDATE, PACKETS, TARGET } from "./plan.mts";
import { completion } from "./cargo.mts";
import { metadataRoots, projectMetadata } from "./metadata.mts";
import { parseManifest, validateShapeDescription } from "./manifest.mts";
import type { FilePin } from "./manifest.mts";

export interface PreparedMetadata {
  id: string; side: string; revision: string; packet: string; instrumented: boolean; features: string[]; artifact_features: string[];
  graph: Json; source: Json; pins: FilePin[]; lock_sha256: string;
}
export function cellPolicies(value: unknown, extraRoot: unknown | null = null): Record<string, unknown>[] {
  const row = record(value, "cell policy source"); fields(row, ["schema", "definitions", "cells"], "cell policies");
  equal(row.schema, "vize.l3-owner-perf-cell-policies.v1", "source-derived policy format");
  const definitions = record(json(row.definitions));
  if (extraRoot !== null) {
    const extra = record(extraRoot); fields(extra, ["schema", "definitions", "root"], "source-derived root shape");
    equal(extra.schema, "vize.l3-owner-perf-shape.v1", "source-derived root shape version");
    for (const [name, shape] of Object.entries(record(extra.definitions))) {
      if (Object.hasOwn(definitions, name)) equal(definitions[name], shape, "source-derived shape definition collision");
      else definitions[name] = json(shape);
    }
    const root = record(extra.root);
    if (!(root.kind === "ref" && root.name === "ROOT")) {
      if (Object.hasOwn(definitions, "ROOT")) equal(definitions.ROOT, root, "ROOT export collision"); else definitions.ROOT = json(root);
    }
    requireThat(Object.hasOwn(definitions, "ROOT"), "closed ROOT export required");
  }
  const wrap = (shape: unknown) => { const wrapped = { kind: "definitions", defs: definitions, root: json(shape) }; validateShapeDescription(wrapped); return wrapped; };
  return array(row.cells).map((value) => {
    const policy = record(json(value));
    fields(policy, ["id", "wire_shape", "work_shape", "work_assertions", "identity_contract", "acceptance", "acceptance_hold_reason"], "per-cell source policy");
    const work = record(policy.work_shape); fields(work, ["B", "C"], "source work sides");
    policy.wire_shape = wrap(policy.wire_shape); policy.work_shape = { B: wrap(work.B), C: wrap(work.C) }; return policy;
  });
}
export function mergePreparedManifest(draft: unknown, descriptors: readonly unknown[], policies: readonly unknown[], metadata: readonly PreparedMetadata[], extraPins: readonly FilePin[], partial = false): Json {
  const row = record(json(draft), "manifest draft"), byId = new Map<string, Record<string, unknown>>();
  for (const value of policies) { const policy = record(value), id = string(policy.id); requireThat(!byId.has(id), "duplicate source policy"); byId.set(id, policy); }
  const cells = descriptors.map((value) => {
    const cell = record(json(value)); fields(cell, ["id", "packet", "repetitions", "input", "options", "window"], "literal Rust cell descriptor");
    const id = string(cell.id), policy = byId.get(id); requireThat(policy !== undefined, `missing source-derived policy ${id}`); byId.delete(id);
    return { ...cell, ...policy };
  });
  requireThat(byId.size === 0, "extra source policy not consumed by literal descriptors");
  equal(PACKETS.map((packet) => cells.filter((cell) => cell.packet === packet).length), [12, 20, 50], "literal D12/S20/Q50 census");
  unique(cells.map((cell) => string(cell.id)), "literal source cells"); row.cells = cells;
  const builds = array(row.builds), used = new Set<string>(), missing: string[] = [], pins = [...array(row.files).map((value) => record(json(value))), ...extraPins];
  for (const value of builds) {
    const build = record(value), id = string(build.id), prepared = metadata.find((entry) => entry.id === id);
    if (prepared === undefined) { missing.push(id); continue; }
    requireThat(!used.has(id), "metadata source used twice"); used.add(id);
    equal([prepared.side, prepared.revision, prepared.packet, prepared.instrumented, prepared.features], [build.side, build.expected_source, build.packet, build.instrumented, build.features], `${id} actual preparation recipe`);
    const lockPin = array(row.files).map((value) => record(value)).find((pin) => pin.scope === "driver" && pin.path === build.lock_path && pin.role === "lock");
    requireThat(lockPin !== undefined, `${id}: frozen external lock absent`); equal(lockPin.sha256, prepared.lock_sha256, `${id} actual metadata lock custody`);
    if (build.feature_graph !== null) equal(build.feature_graph, prepared.graph, `${id} preexisting feature graph`);
    if (build.metadata_source !== null) equal(build.metadata_source, prepared.source, `${id} preexisting metadata custody`);
    if (build.artifact_features !== null) equal([...strings(build.artifact_features, "draft artifact features")].sort(), [...prepared.artifact_features].sort(), `${id} root features`);
    build.feature_graph = prepared.graph; build.metadata_source = prepared.source; build.artifact_features = prepared.artifact_features;
    pins.push(...prepared.pins);
  }
  requireThat(metadata.length === used.size, "extra metadata input not consumed by a declared build");
  const uniquePins = new Map<string, unknown>();
  for (const pin of pins) {
    const row = record(pin), key = `${string(row.scope)}/${relativePath(row.path, "file pin")}`, previous = uniquePins.get(key);
    if (previous !== undefined) equal(previous, pin, "source pin collision"); else uniquePins.set(key, pin);
  }
  row.files = [...uniquePins.values()];
  const missingRuntimeIdentity = ["rustc_sha256", "cargo_sha256", "rustc_vv", "cargo_version"].flatMap((field) => {
    const value = row[field];
    if (typeof value === "string") return [];
    const unavailable = record(value, `${field} source preparation identity`); fields(unavailable, ["kind", "reason"], "unavailable runtime tool identity");
    equal(unavailable.kind, "unavailable", "honest missing runtime identity"); return [{ field, reason: string(unavailable.reason) }];
  });
  if (partial) return json({ schema: "vize.l3-owner-perf-manifest-preparation.v1", preparation_only: true, runtime_authorized: false,
    missing_metadata_builds: missing, missing_runtime_tool_identity: missingRuntimeIdentity,
    status: missing.length > 0 ? "incomplete-metadata" : missingRuntimeIdentity.length > 0 ? "graphs-complete-runtime-identity-missing" : "complete-source-preparation-no-runtime-authorization", draft: row });
  requireThat(missing.length === 0, `cannot freeze: missing metadata graphs ${missing.join(",")}`);
  parseManifest(row); return json(row);
}
function physicalFile(driver: string, path: string): { path: string; relative: string; bytes: Buffer } {
  const physical = realpathSync(isAbsolute(path) ? path : resolve(driver, relativePath(path, "preparation input")));
  requireThat(physical.startsWith(`${driver}/`) && lstatSync(physical).isFile(), "preparation file must remain inside the frozen driver capsule");
  return { path: physical, relative: relative(driver, physical), bytes: readFileSync(physical) };
}
export function readPreparedMetadata(driver: string, preparationPath: string): PreparedMetadata {
  const prepFile = physicalFile(driver, preparationPath), prep = record(parse(prepFile.bytes.toString("utf8"), "metadata preparation"));
  fields(prep, ["kind", "side", "revision", "packet", "instrumented", "features", "artifact_features", "source_realpath", "package_realpath", "cargo_home", "metadata_sha256", "lock_sha256", ...Object.hasOwn(prep, "metadata_path") ? ["metadata_path", "stderr_path", "status_path"] : []], "metadata preparation");
  equal(prep.kind, "source-preparation-only-no-rust-build", "honest metadata preparation provenance");
  const side = string(prep.side), packet = string(prep.packet); requireThat(side === "B" || side === "C", "metadata source side"); requireThat(PACKETS.some((name) => name === packet), "metadata packet");
  requireThat(typeof prep.instrumented === "boolean", "instrumented boolean required");
  equal(prep.revision, side === "B" ? BASELINE : CANDIDATE, "metadata exact source revision");
  const suffix = (extension: string) => prepFile.relative.replace(/\.preparation\.json$/u, extension);
  requireThat(prepFile.relative.endsWith(".preparation.json"), "exact metadata preparation filename required");
  const stdout = physicalFile(driver, Object.hasOwn(prep, "metadata_path") ? string(prep.metadata_path) : suffix(".stdout.json"));
  const stderr = physicalFile(driver, Object.hasOwn(prep, "stderr_path") ? string(prep.stderr_path) : suffix(".stderr.log"));
  const status = physicalFile(driver, Object.hasOwn(prep, "status_path") ? string(prep.status_path) : suffix(".status.json"));
  equal(sha256(stdout.bytes), hash(prep.metadata_sha256), "complete actual preparation metadata hash");
  const result = record(parse(status.bytes.toString("utf8"), "metadata status")); fields(result, ["argv", "cwd", "status", "signal", "error", "source_realpath"], "metadata raw status");
  completion({ code: result.status, signal: result.signal, error: result.error }, "source-preparation Cargo metadata");
  equal(result.source_realpath, prep.source_realpath, "metadata source custody relation"); string(result.cwd); const argv = strings(result.argv, "actual metadata argv");
  const cargo = argv[0]; requireThat(cargo !== undefined && isAbsolute(cargo), "actual absolute preparation Cargo executable");
  const features = strings(prep.features, "actual preparation features");
  equal(argv, [cargo, "metadata", "--locked", "--offline", "--format-version", "1", "--filter-platform", TARGET, "--manifest-path", "/tmp/l3-owner-build/package/Cargo.toml", "--no-default-features", "--features", features.join(",")], "actual offline metadata command (never a Rust build)");
  const raw = record(parse(stdout.bytes.toString("utf8"), "actual full metadata"));
  const roots = metadataRoots({ source: prep.source_realpath, package: prep.package_realpath, cargo_home: prep.cargo_home, metadata_target: raw.target_directory });
  const resolveGraph = record(raw.resolve), rootId = string(resolveGraph.root), matches = array(resolveGraph.nodes).map((value) => record(value)).filter((row) => row.id === rootId);
  requireThat(matches.length === 1, "one genuine resolved external root node required"); const rootNode = matches[0]; requireThat(rootNode !== undefined, "root node missing");
  const artifactFeatures = strings(rootNode.features, "actual resolved root features"); equal(artifactFeatures, prep.artifact_features, "preparation root features");
  const receipts = [{ kind: "stderr", file: stderr }, { kind: "status", file: status }, { kind: "preparation", file: prepFile }];
  const pins: FilePin[] = [stdout, stderr, status, prepFile].map((file) => ({ scope: "driver", path: file.relative, sha256: sha256(file.bytes), role: "metadata" }));
  return { id: `${packet}-${side}-${prep.instrumented ? "instruction" : "native"}`, side, revision: string(prep.revision), packet, instrumented: prep.instrumented, features, artifact_features: artifactFeatures, lock_sha256: hash(prep.lock_sha256),
    graph: projectMetadata(raw, roots), source: json({ path: stdout.relative, sha256: sha256(stdout.bytes), roots, preparation_only: true,
      receipt_files: receipts.map(({ kind, file }) => ({ kind, path: file.relative, sha256: sha256(file.bytes) })) }), pins };
}
export function main(argv: readonly string[]): void {
  const args = new Map<string, string>(); let partial = false;
  for (let index = 0; index < argv.length; index++) {
    const key = argv[index]; requireThat(key !== undefined, "argument missing");
    if (key === "--partial") { requireThat(!partial, "duplicate partial"); partial = true; continue; }
    requireThat(["--draft", "--driver", "--index"].includes(key) && !args.has(key), "unknown/duplicate preparation argument");
    const value = argv[++index]; requireThat(value !== undefined && isAbsolute(value), "absolute preparation path required"); args.set(key, value);
  }
  const option = (key: string): string => { const value = args.get(key); requireThat(value !== undefined, `required ${key}`); return realpathSync(value); };
  const driver = option("--driver"), draft = parse(readFileSync(option("--draft"), "utf8")), index = record(parse(readFileSync(option("--index"), "utf8")));
  fields(index, ["schema", "preparations"], "metadata preparation index"); equal(index.schema, "vize.l3-owner-perf-metadata-inputs.v1", "preparation index format");
  const metadata = strings(index.preparations, "actual final preparation paths").map((path) => readPreparedMetadata(driver, path));
  const descriptors: unknown[] = [], policies: unknown[] = [], pins: FilePin[] = [];
  const load = (path: string): unknown => { const file = physicalFile(driver, path); pins.push({ scope: "driver", path: file.relative, sha256: sha256(file.bytes), role: "source" }); return parse(file.bytes.toString("utf8"), path); };
  for (const [folder, schema] of [["direct", "schemas.json"], ["shipping", "product_shapes.json"], ["query", "schemas.json"]]) {
    requireThat(folder !== undefined && schema !== undefined, "fixed schema source missing");
    descriptors.push(...array(load(`src/${folder}/cells.json`)));
    policies.push(...cellPolicies(load(`src/${folder}/${schema}`), folder === "shipping" ? load("src/shipping/root_shape.json") : null));
  }
  const result = mergePreparedManifest(draft, descriptors, policies, metadata, pins, partial);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}
const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  try { main(process.argv.slice(2)); } catch (error: unknown) { process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`); process.exitCode = 1; }
}
