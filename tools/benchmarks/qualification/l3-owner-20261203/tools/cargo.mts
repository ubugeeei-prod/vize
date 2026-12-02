/** Strict Cargo JSON provenance. Status is checked before stdout can become evidence. */
import { array, boolean, equal, fields, integer, parse, record, requireThat, string, strings, unique } from "./guards.mts";
import { TARGET } from "./plan.mts";
import type { Build, Manifest } from "./manifest.mts";
import { projectMetadata } from "./metadata.mts";
import type { MetadataRoots } from "./metadata.mts";

export const BUILD_ROOT = "/tmp/l3-owner-build";
export const SOURCE_ALIAS = `${BUILD_ROOT}/source`;
export const PACKAGE_ALIAS = `${BUILD_ROOT}/package`;
export interface Exit { code: number | null; signal: string | null; error: string | null }
export function completion(value: unknown, where: string): Exit {
  const row = record(value, where); fields(row, ["code", "signal", "error"], where);
  const code = row.code === null ? null : integer(row.code, `${where}.code`);
  const signal = row.signal === null ? null : string(row.signal, `${where}.signal`);
  const error = row.error === null ? null : string(row.error, `${where}.error`);
  requireThat(code === 0 && signal === null && error === null, `${where}: process completion failed; raw stdout/stderr must be retained`);
  return { code, signal, error };
}
export function buildEnvironment(cargoHome: string, rustcPath: string): Record<string, string> {
  return { PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C", CARGO_HOME: cargoHome,
    RUSTC: rustcPath, CARGO_INCREMENTAL: "0", SOURCE_DATE_EPOCH: "1795532544", RUSTFLAGS: "-C target-cpu=x86-64" };
}
export function buildArgs(build: Build, metadata = false): string[] {
  const args = metadata ? ["metadata", "--locked", "--format-version", "1", "--filter-platform", TARGET] : ["build", "--locked", "--profile", "release", "--target", TARGET];
  args.push("--manifest-path", `${PACKAGE_ALIAS}/Cargo.toml`, "--no-default-features", "--features", build.features.join(","));
  if (!metadata) args.push("-p", build.package, "--bin", build.target_name, "--target-dir", build.target_dir, "--message-format=json");
  return args;
}
function span(value: unknown): void {
  const row = record(value, "rustc span");
  fields(row, ["file_name", "byte_start", "byte_end", "line_start", "line_end", "column_start", "column_end", "is_primary", "text", "label", "suggested_replacement", "suggestion_applicability", "expansion"], "rustc span");
  for (const key of ["file_name"]) string(row[key], `span.${key}`, true);
  for (const key of ["byte_start", "byte_end", "line_start", "line_end", "column_start", "column_end"]) integer(row[key], `span.${key}`);
  boolean(row.is_primary, "span.is_primary");
  if (row.label !== null) string(row.label, "span.label", true);
  array(row.text, "span.text").forEach((value) => {
    const text = record(value); fields(text, ["text", "highlight_start", "highlight_end"], "span text");
    string(text.text, "span text", true); integer(text.highlight_start); integer(text.highlight_end);
  });
  if (row.suggested_replacement !== null) string(row.suggested_replacement, "replacement", true);
  if (row.suggestion_applicability !== null) string(row.suggestion_applicability, "applicability");
  if (row.expansion !== null) {
    const expansion = record(row.expansion); fields(expansion, ["span", "macro_decl_name", "def_site_span"], "expansion");
    string(expansion.macro_decl_name); span(expansion.span); if (expansion.def_site_span !== null) span(expansion.def_site_span);
  }
}
function diagnostic(value: unknown): void {
  const row = record(value, "rustc diagnostic");
  fields(row, ["rendered", "$message_type", "children", "code", "level", "message", "spans"].filter((key) => key !== "$message_type" || Object.hasOwn(row, key)), "diagnostic");
  if (Object.hasOwn(row, "$message_type")) equal(row.$message_type, "diagnostic", "diagnostic message type");
  string(row.message, "diagnostic message", true); const level = string(row.level, "diagnostic level");
  requireThat(["warning", "note", "help", "failure-note"].includes(level), `unexpected rustc diagnostic level ${level}`);
  if (row.rendered !== null) string(row.rendered, "rendered diagnostic", true);
  if (row.code !== null) { const code = record(row.code); fields(code, ["code", "explanation"], "diagnostic code"); string(code.code); if (code.explanation !== null) string(code.explanation, "explanation", true); }
  array(row.spans).forEach(span); array(row.children).forEach(diagnostic);
}
function target(value: unknown): Record<string, unknown> {
  const row = record(value, "cargo target");
  fields(row, ["kind", "crate_types", "name", "src_path", "edition", "doc", "doctest", "test", ...Object.hasOwn(row, "required-features") ? ["required-features"] : []], "cargo target");
  strings(row.kind, "target kind"); strings(row.crate_types, "crate types"); string(row.name); string(row.src_path); string(row.edition);
  for (const key of ["doc", "doctest", "test"]) boolean(row[key], `target.${key}`);
  if (Object.hasOwn(row, "required-features")) strings(row["required-features"], "required target features");
  return row;
}
export interface Artifact { executable: string; src_path: string; package_id: string; filenames: string[]; features: string[]; manifest_path: string }
export function cargoArtifacts(stdout: string, status: unknown, build: Build): Artifact {
  completion(status, "cargo build");
  requireThat(stdout.endsWith("\n"), "Cargo JSONL must retain final newline");
  let finished = 0; const chosen: Artifact[] = [];
  const lines = stdout.slice(0, -1).split("\n");
  for (const [index, line] of lines.entries()) {
    requireThat(line.length > 0, "empty Cargo JSON record"); const row = record(parse(line, "Cargo JSON")), reason = string(row.reason, "Cargo reason");
    requireThat(finished === 0, "Cargo JSON after build-finished");
    if (reason === "build-finished") { fields(row, ["reason", "success"], reason); equal(row.success, true, "cargo finished success"); requireThat(index === lines.length - 1, "Cargo finished must be last"); finished++; continue; }
    if (reason === "compiler-artifact") {
      fields(row, ["reason", "package_id", "manifest_path", "target", "profile", "features", "filenames", "executable", "fresh"], reason);
      const packageId = string(row.package_id), manifestPath = string(row.manifest_path), emittedTarget = target(row.target), profile = record(row.profile);
      fields(profile, ["opt_level", "debuginfo", "debug_assertions", "overflow_checks", "test"], "artifact profile");
      string(profile.opt_level); integer(profile.debuginfo); boolean(profile.debug_assertions); boolean(profile.overflow_checks); boolean(profile.test); boolean(row.fresh);
      const features = strings(row.features, "artifact features"), filenames = strings(row.filenames, "artifact filenames"); unique(filenames, "artifact filenames");
      if (row.executable !== null) {
        const executable = string(row.executable);
        if (emittedTarget.name === build.target_name && manifestPath === `${PACKAGE_ALIAS}/Cargo.toml`) {
          equal(packageId, `path+file://${PACKAGE_ALIAS}#vize_l3_production_profile@0.0.0`, "actual Cargo package/source identity");
          equal(emittedTarget.kind, ["bin"], "binary target kind"); equal(emittedTarget.crate_types, ["bin"], "binary crate types");
          equal(profile, { opt_level: "3", debuginfo: 0, debug_assertions: false, overflow_checks: false, test: false }, "effective release artifact profile");
          equal([...features].sort(), [...build.artifact_features].sort(), "effective root artifact features");
          requireThat(executable === `${build.target_dir}/${TARGET}/release/${build.target_name}` && filenames.includes(executable), "actual executable/filename differs");
          requireThat(string(emittedTarget.src_path) === `${PACKAGE_ALIAS}/src/main.rs`, "actual external target source missing");
          chosen.push({ executable, src_path: string(emittedTarget.src_path), package_id: packageId, filenames, features, manifest_path: manifestPath });
        }
      }
      continue;
    }
    if (reason === "compiler-message") { fields(row, ["reason", "package_id", "manifest_path", "target", "message"], reason); string(row.package_id); string(row.manifest_path); target(row.target); diagnostic(row.message); continue; }
    if (reason === "build-script-executed") {
      fields(row, ["reason", "package_id", "linked_libs", "linked_paths", "cfgs", "env", "out_dir"], reason);
      string(row.package_id); string(row.out_dir); strings(row.linked_libs, "linked libs"); strings(row.linked_paths, "linked paths"); strings(row.cfgs, "cfgs");
      array(row.env).forEach((value) => {
        const pair = array(value, "build script env pair");
        requireThat(pair.length === 2, "build script env pair");
        string(pair[0], "build script env key");
        string(pair[1], "build script env value", true);
      }); continue;
    }
    throw new Error(`unknown Cargo JSON reason ${reason}`);
  }
  requireThat(finished === 1 && chosen.length === 1, "one successful finished record and one real executable required");
  const artifact = chosen[0]; requireThat(artifact !== undefined, "executable absent"); return artifact;
}
export function metadataGraph(stdout: string, status: unknown, build: Build, roots: MetadataRoots): void {
  completion(status, "cargo metadata"); const row = record(parse(stdout, "cargo metadata"));
  // Full raw graph is pinned independently for each recipe; never equate the B/C graphs.
  const packages = array(row.packages, "metadata packages"), resolve = record(row.resolve, "metadata resolve");
  requireThat(packages.length > 0, "resolved packages absent");
  const ids = packages.map((value) => { const pkg = record(value); string(pkg.name); string(pkg.version); string(pkg.manifest_path); array(pkg.targets).forEach(target); return string(pkg.id); });
  unique(ids, "resolved package ids");
  const nodes = array(resolve.nodes, "resolved nodes");
  for (const value of nodes) {
    const node = record(value); requireThat(ids.includes(string(node.id)), "resolved node has no package");
    strings(node.features, "resolved features"); strings(node.dependencies, "resolved dependencies");
    array(node.deps).forEach((value) => { const dep = record(value); string(dep.name); requireThat(ids.includes(string(dep.pkg)), "foreign resolved dependency"); array(dep.dep_kinds).forEach((value) => { const kind = record(value); if (kind.kind !== null) string(kind.kind); if (kind.target !== null) string(kind.target); }); });
  }
  equal(projectMetadata(row, roots), build.feature_graph, "full resolved feature/package graph with typed physical relocation");
}
export function validateToolchain(manifest: Manifest, rustc: string, cargo: string): void {
  equal(rustc, manifest.rustc_vv, "physical rustc -vV"); equal(cargo, manifest.cargo_version, "physical cargo -V");
  requireThat(/^rustc 1\.100\.0 /u.test(rustc) && rustc.includes("host: x86_64-unknown-linux-gnu\n"), "pinned Rust 1.100.0 Linux host required");
  requireThat(/^cargo 1\.100\.0 /u.test(cargo), "pinned Cargo 1.100.0 required");
}
