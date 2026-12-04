/** Frozen callback supplement, authenticated normal/instruction dependencies and packets. */
import assert from "node:assert/strict";
import { accessSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { array, number, object, parseJson, readText, requiredEnv, sha256, string, writeJson } from "./patina-profile-support.ts";
import type { JsonObject } from "./patina-profile-support.ts";

export const CALLBACK_SOURCE_SHA = "982b81b510012e092ec27807ac4bf938184b7d43371593fd65bb802cb6b6993c";
export const CALLBACK_PROTOCOL_SHA = "203961994c0cb36593c1c9eea2ab24bcd026aa8c292cd9503947f4cac3a0e108";
export const SOURCE_CARGO_CONFIG_SHA = "ac9338171844bfa23c11452b0e67caaffe23c1adeca9109c3966ff16dcc9b8f7";
export interface CallbackCase { id: string; d: number; n: number; total: number; work: string[]; metadata: number[] }
export interface CallbackControl { id: string; executions: string; work: string[]; metadata: number[] }
export interface CallbackLibraries { libraries: { name: string; path: string; sha256: string; artifact: JsonObject }[]; dependencies: { path: string; sha256: string; artifact: JsonObject }[]; nativeDependencies: { path: string; sha256: string }[]; search: string[]; native: string[]; criterionProtocol: { name: string; path: string; sha256: string; packageChecksum: string; manifestSha256: string; artifact: JsonObject }[] }

export function u64(raw: unknown): string {
  assert(typeof raw === "string" && /^(0|[1-9][0-9]*)$/u.test(raw), "canonical u64 decimal string required");
  assert(BigInt(raw) <= 18446744073709551615n, "u64 overflow"); return raw;
}
export function callbackCases(): CallbackCase[] {
  const bytes = readFileSync(new URL("./patina-directive-callback-protocol.json", import.meta.url));
  assert.equal(sha256(bytes), CALLBACK_PROTOCOL_SHA);
  assert.equal(sha256(readFileSync(new URL("./patina-directive-callback.rs", import.meta.url))), CALLBACK_SOURCE_SHA);
  const plan = object(parseJson(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  const cases = array(plan.matrix).map((raw) => { const row = object(raw); return {
    id: string(row.reportId), d: number(row.sites), n: number(row.directiveCardinality), total: number(row.allInputCardinality),
    work: array(row.expectedWork).map(u64), metadata: array(row.expectedMetadata).map(number),
  }; });
  const expected = [1, 64].flatMap((d) => [0, 1, 9, 17, 33].map((n) => `patina_callback_d${d}_n${n}`));
  assert.deepEqual(cases.map((row) => row.id), expected);
  for (const row of cases) { assert.equal(row.total, row.n === 0 ? 0 : 2 * row.n + 1); assert.equal(row.work.length, 4); assert.deepEqual(row.metadata, [row.total, row.total, row.total, 0, row.total]); }
  return cases;
}
export function callbackControls(stdout: string, cases = callbackCases()): CallbackControl[] {
  const packets = [...stdout.matchAll(/^CONTROL (.+)$/gmu)].map((match) => object(parseJson(match[1] ?? "")));
  assert.equal(packets.length, cases.length, "all callback CONTROL packets required");
  return packets.map((row, i) => {
    const expected = cases[i]; assert(expected);
    assert.deepEqual(Object.keys(row).sort(), ["d", "n", "total", "work", "metadata", "executions"].sort());
    assert.equal(row.d, expected.d); assert.equal(row.n, expected.n); assert.equal(row.total, expected.total);
    const work = array(row.work).map(u64), metadata = array(row.metadata).map(number), executions = u64(row.executions);
    assert(BigInt(executions) > 0n, "callback case did not execute");
    assert(metadata.every((value) => Number.isSafeInteger(value) && value >= 0));
    assert.deepEqual(work, expected.work); assert.deepEqual(metadata, expected.metadata);
    return { id: expected.id, executions, work, metadata };
  });
}
export function callbackLibraries(stdout: string, source: string, instruction: boolean): CallbackLibraries {
  const rows = stdout.split(/\r?\n/u).filter(Boolean).map((line) => object(parseJson(line)));
  const libraries = ["criterion", "davinci_harness", "vize_l0", "vize_patina"].map((name) => {
    const found = rows.filter((row) => row.reason === "compiler-artifact" && object(row.target).name === name);
    assert.equal(found.length, 1, name); const artifact = found[0]; assert(artifact);
    assert.deepEqual(object(artifact.target).kind, ["lib"]);
    assert.deepEqual(object(artifact.target).crate_types, ["lib"]);
    const profile = object(artifact.profile); assert.equal(profile.test, false); assert.equal(profile.opt_level, "3"); assert.equal(profile.debug_assertions, false); assert.equal(profile.overflow_checks, false); assert.equal(artifact.fresh, false);
    const features = array(artifact.features).map(string);
    if (name === "vize_patina") assert.deepEqual(features, []);
    if (name === "davinci_harness") assert.deepEqual(features, instruction ? ["instruction-counts"] : []);
    if (name === "vize_l0") { assert(features.includes("default")); assert(!features.includes("js-string-values") && !features.includes("micro-profiling")); }
    if (name !== "criterion") {
      const directory = name === "davinci_harness" ? "tools/benchmarks/crates/davinci_harness" : name === "vize_l0" ? "davinci/vize_l0" : "crates/vize_patina";
      assert(string(artifact.package_id).startsWith("path+" + pathToFileURL(join(source, directory)).href + "#"));
      assert.equal(artifact.manifest_path, join(source, directory, "Cargo.toml"));
      assert.equal(object(artifact.target).src_path, join(source, directory, "src/lib.rs"));
    } else { assert(string(artifact.package_id).endsWith("#criterion@0.8.2")); assert.deepEqual(features, ["cargo_bench_support", "default", "plotters", "rayon"]); }
    const files = array(artifact.filenames).map(string).filter((path) => path.endsWith(".rlib")); assert.equal(files.length, 1); const path = files[0]; assert(path);
    return { name, path, sha256: sha256(readFileSync(path)), artifact };
  });
  const search = [...new Set(rows.filter((row) => row.reason === "compiler-artifact").flatMap((row) => array(row.filenames).map(string).filter((path) => /\.(rlib|rmeta|so)$/u.test(path)).map(dirname)))].sort();
  const native = [...new Set(rows.filter((row) => row.reason === "build-script-executed").flatMap((row) => array(row.linked_paths).map(string)))].sort();
  const nativeDependencies: { path: string; sha256: string }[] = [];
  const visit = (path: string): void => { if (statSync(path).isDirectory()) for (const name of readdirSync(path).sort()) visit(join(path, name)); else if (/\.(a|o|so)$/u.test(path)) nativeDependencies.push({ path, sha256: sha256(readFileSync(path)) }); };
  for (const path of native) { assert(/^(native|all)=\//u.test(path)); visit(path.slice(path.indexOf("=") + 1)); }
  const dependencies = rows.filter((row) => row.reason === "compiler-artifact").flatMap((artifact) => array(artifact.filenames).map(string).filter((path) => /\.(rlib|rmeta|so)$/u.test(path)).map((path) => ({ path, sha256: sha256(readFileSync(path)), artifact })));
  const lock = readText(join(source, "Cargo.lock"));
  const criterionPins = { criterion: ["5d673f670c9d6233980f905ec707fa0ebbb05c247c8ac57cf28cc163f8d32ad9", "950046b2aa2492f9a536f5f4f9a3de7b9e2476e575e05bd6c333371add4d98f3"], criterion_plot: ["de2d5174273ab21b1399fbcdf601b2a24fd0d5a31c50adbe4cc9baec9e95170b", "d8d80a2f4f5b554395e47b5d8305bc3d27813bacb73493eb1001e8f76dae29ea"] } as const;
  const criterionProtocol = (["criterion", "criterion_plot"] as const).map((name) => {
    const found = rows.filter((row) => row.reason === "compiler-artifact" && object(row.target).name === name); assert.equal(found.length, 1); const artifact = found[0]; assert(artifact);
    const packageName = name.replaceAll("_", "-"); assert(string(artifact.package_id).endsWith("#" + packageName + "@0.8.2"));
    const path = string(object(artifact.target).src_path), directory = dirname(string(artifact.manifest_path));
    assert.equal(path, join(directory, "src/lib.rs")); const [sourceSha256, packageChecksum] = criterionPins[name];
    const block = lock.split("[[package]]").filter((entry) => entry.startsWith('\nname = "' + packageName + '"\nversion = "0.8.2"\n')); assert.equal(block.length, 1); assert(block[0]?.includes('checksum = "' + packageChecksum + '"'));
    const digest = sha256(readFileSync(path)); assert.equal(digest, sourceSha256);
    return { name, path, sha256: digest, packageChecksum, manifestSha256: sha256(readFileSync(string(artifact.manifest_path))), artifact };
  });
  return { libraries, dependencies, nativeDependencies, search, native, criterionProtocol };
}
/** Qualification-host admission only: exact setup-wild output, without rewriting Cargo config. */
export function validateGlobalCargoConfig(config: string, wild: string): void {
  const lines = config.split(/\r?\n/u).filter((line) => line.trim() !== "" && line !== "# Added by wild GitHub Action");
  assert.deepEqual(lines, ["gnu", "musl"].flatMap((libc) => [
    `[target.x86_64-unknown-linux-${libc}]`, 'linker = "clang"', `rustflags = ["-Clink-arg=--ld-path=${wild}"]`,
  ]), "global Cargo config must contain only the exact generated GNU then MUSL Wild blocks");
}
type CargoConfigKind = "driver" | "source" | "global" | "unknown";
interface CargoConfigSearch { directories: string[]; absent: string[]; files: { path: string; kind: CargoConfigKind; sha256: string; text: string }[] }
/** Capture both lexical and physical ancestor searches before refusing an unknown config. */
export function authenticateCargoConfigSearch(root: string, source: string, cargoHome: string, wild: string): CargoConfigSearch {
  const driverRoots = [...new Set([resolve(root), realpathSync(root)])], sourceRoots = [...new Set([resolve(source), realpathSync(source)])];
  const homes = [...new Set([resolve(cargoHome), realpathSync(cargoHome)])], allowed = new Map<string, CargoConfigKind>();
  for (const path of driverRoots) allowed.set(join(path, ".cargo/config.toml"), "driver");
  for (const path of sourceRoots) allowed.set(join(path, ".cargo/config.toml"), "source");
  for (const path of homes) allowed.set(join(path, "config.toml"), "global");
  const directories = new Set<string>();
  for (const path of [...driverRoots, ...sourceRoots]) for (let directory = path; ; directory = dirname(directory)) { directories.add(directory); if (dirname(directory) === directory) break; }
  const candidates = [...new Set([...directories].flatMap((path) => [join(path, ".cargo/config"), join(path, ".cargo/config.toml")]).concat(homes.flatMap((path) => [join(path, "config"), join(path, "config.toml")])) )].sort();
  const snapshot: CargoConfigSearch = { directories: [...directories].sort(), absent: [], files: [] };
  for (const path of candidates) {
    if (lstatSync(path, { throwIfNoEntry: false }) === undefined) snapshot.absent.push(path);
    else { const text = readText(path); snapshot.files.push({ path, kind: allowed.get(path) ?? "unknown", sha256: sha256(text), text }); }
  }
  const out = join(root, "patina-directive-performance"); mkdirSync(out, { recursive: true });
  const index = readdirSync(out).filter((name) => /^cargo-config-search-[0-9]+\.json$/u.test(name)).length;
  writeJson(join(out, `cargo-config-search-${index}.json`), snapshot, true);
  for (const path of [join(resolve(root), ".cargo/config.toml"), join(resolve(source), ".cargo/config.toml"), join(resolve(cargoHome), "config.toml")]) assert(snapshot.files.some((file) => file.path === path), "required Cargo config is absent: " + path);
  for (const file of snapshot.files) {
    assert.notEqual(file.kind, "unknown", "unknown ancestor/legacy Cargo config refuses this qualification host: " + file.path);
    if (file.kind === "global") validateGlobalCargoConfig(file.text, wild);
    else assert.equal(file.sha256, SOURCE_CARGO_CONFIG_SHA, "source/driver Cargo config differs from exact a857 source: " + file.path);
  }
  return snapshot;
}
/** Mirror the actual setup-wild Cargo configuration; RUSTFLAGS overrides its rustflags in Ir only. */
export function directLinker(root: string, instruction: boolean): string[] {
  const cargoHome = join(homedir(), ".cargo"), configPath = join(cargoHome, "config.toml");
  assert(!("CARGO_HOME" in process.env) || resolve(requiredEnv("CARGO_HOME")) === cargoHome);
  for (const key of ["CARGO_BUILD_RUSTFLAGS", "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS"]) assert(!(key in process.env), "unexpected override, including an empty value: " + key);
  assert(!("CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER" in process.env) || process.env.CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER === "clang");
  const wild = join(requiredEnv("RUNNER_TEMP"), "wild-install/wild");
  const cargoSearch = authenticateCargoConfigSearch(root, join(root, "measurement-source"), cargoHome, wild), config = readText(configPath);
  const clangCandidates = (process.env.PATH ?? "").split(":").map((directory) => join(directory, "clang"));
  const clang = clangCandidates.find((path) => { try { accessSync(path, constants.X_OK); return true; } catch { return false; } }); assert(clang);
  const argv = ["-C", "linker=clang", ...(instruction ? [] : ["-C", "link-arg=--ld-path=" + wild])];
  const driverConfigPath = join(root, ".cargo/config.toml"), driverConfig = readFileSync(driverConfigPath);
  for (const side of ["base", "head"]) assert(driverConfig.equals(readFileSync(join(root, side, ".cargo/config.toml"))));
  const receipt = { configPath, configSha256: sha256(config), config, cargoSearch, driverConfig: { path: driverConfigPath, sha256: sha256(driverConfig), text: new TextDecoder("utf-8", { fatal: true }).decode(driverConfig) }, clang: { path: clang, realpath: realpathSync(clang), sha256: sha256(readFileSync(clang)) }, wild: { path: wild, realpath: realpathSync(wild), sha256: sha256(readFileSync(wild)) }, instruction, argv, scope: "Exact Cargo linker/config inputs mirrored for this direct rustc link; Ir RUSTFLAGS overrides config rustflags but preserves clang linker" };
  const output = join(root, "patina-directive-performance", instruction ? "instruction-direct-linker.json" : "normal-direct-linker.json");
  if (existsSync(output)) assert.deepEqual(object(parseJson(readText(output))), receipt); else writeJson(output, receipt, true);
  return argv;
}
export function callbackLinkArgv(root: string, binary: string, libraries: CallbackLibraries, instruction: boolean): string[] {
  for (const row of [...libraries.dependencies, ...libraries.nativeDependencies]) assert.equal(sha256(readFileSync(row.path)), row.sha256);
  return ["rustc", "--edition=2024", "--crate-name", "patina_callback_observer", "--error-format=json", "-C", "opt-level=3", "-C", "lto=fat", "-C", "codegen-units=1", "-C", "debug-assertions=off", "-C", "overflow-checks=off", ...directLinker(root, instruction), ...(instruction ? ["-C", "target-cpu=x86-64"] : []),
    ...libraries.libraries.flatMap((row) => ["--extern", `${row.name}=${row.path}`]), ...libraries.search.flatMap((path) => ["-L", `dependency=${path}`]), ...libraries.native.flatMap((path) => ["-L", path]), join(root, "tools/benchmarks/scripts/patina-directive-callback.rs"), "-o", binary];
}
