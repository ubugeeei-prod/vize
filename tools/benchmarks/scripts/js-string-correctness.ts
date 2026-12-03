import assert from "node:assert/strict";
import { constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { assertFreshTarget, retainedCommand } from "./patina-command.ts";
import type { CommandEvidence } from "./patina-command.ts";
import { array, object, parseJson, requiredEnv, sha256, string, writeJson } from "./patina-profile-support.ts";
import type { JsonObject } from "./patina-profile-support.ts";

const SOURCE = "cd6196b54660c51276b1d744ea089e54e8ba70dd";
const BASE = "ec062b5343ba8ce917b3c621124f6516ae05a0cb";
const INTEGRATIONS = ["expression_guard_right_associative", "fact_demand", "hash_domains", "profile_allocation_thread_law"];
const PUBLIC_SOURCE = readFileSync(new URL("./js-string-public-api.rs", import.meta.url), "utf8");
const PLAN_BYTES = readFileSync(new URL("./js-string-contracts.json", import.meta.url));
const PLAN = object(parseJson(PLAN_BYTES.toString("utf8")));
assert.equal(PLAN.source, SOURCE); assert.equal(PLAN.base, BASE);

export function validateOracle(stdout: string): number {
  const expected = [Array.from({ length: 65536 }, (_, i) => i), [0xd800, 0xd800, 0xdc00, 0xdc00, 0xfffd, 0x44, 0x38, 0x30, 0x30]];
  const ids = ["all-code-units", "adjacent-surrogates"];
  const rows = array(parseJson(stdout)); assert.equal(rows.length, 2);
  let count = 0;
  for (const [i, raw] of rows.entries()) {
    const row = object(raw), units = expected[i]; assert(units); assert.equal(row.id, ids[i]);
    const literal = string(row.literal); assert(literal.startsWith('"') && literal.endsWith('"'));
    const value: unknown = runInNewContext(`(${literal})`, Object.create(null), { timeout: 1000, contextCodeGeneration: { strings: false, wasm: false } });
    assert.equal(typeof value, "string"); assert(typeof value === "string"); assert.equal(value.length, units.length);
    for (const [index, unit] of units.entries()) assert.equal(value.charCodeAt(index), unit, `${ids[i]} code unit ${index}`);
    count += units.length;
  }
  assert.equal(count, 65545); return count;
}
export function validateTestRun(list: string, stdout: string): { passed: number; ignored: number; listed: string[] } {
  const listed = list.split("\n").filter((line) => line.endsWith(": test")).map((line) => line.slice(0, -6));
  assert(listed.length > 0); assert.equal(new Set(listed).size, listed.length);
  const results = [...stdout.matchAll(/^test (.+) \.\.\. (ok|ignored(?:, .*)?)$/gmu)];
  const summary = [...stdout.matchAll(/^test result: ok\. (\d+) passed; 0 failed; (\d+) ignored; \d+ measured; 0 filtered out;/gmu)];
  assert.equal(summary.length, 1); const total = summary[0]; assert(total);
  const passed = Number(total[1]), ignored = Number(total[2]); assert(passed > 0);
  assert.equal(results.length, listed.length); assert.equal(passed + ignored, listed.length);
  assert.deepEqual(results.map((row) => row[1]).sort(), [...listed].sort());
  assert.equal(results.filter((row) => row[2] === "ok").length, passed);
  return { passed, ignored, listed };
}

export function validateFeatureTests(listed: readonly string[], enabled: boolean): void {
  const expected = array(PLAN.newTests).map((raw) => "js_string::tests::" + string(object(raw).name));
  assert.equal(expected.length, 3);
  for (const name of expected) assert.equal(listed.includes(name), enabled, `feature-enabled=${enabled}: ${name}`);
}

async function main(): Promise<void> {
  const root = resolve(requiredEnv("GITHUB_WORKSPACE")), source = join(root, "head"), out = join(root, "js-string-correctness");
  const phase = process.argv.includes("--preflight-only") ? "preflight" : "correctness";
  const started = Number(requiredEnv("VIZE_QUALIFICATION_STARTED_SECONDS")); assert(Number.isSafeInteger(started) && started > 0);
  const deadlineAtMs = started * 1000 + 31 * 60 * 1000; mkdirSync(out, { recursive: true });
  const commands: CommandEvidence[] = [], receipt: Record<string, unknown> = { phase, source: SOURCE, base: BASE, driver: requiredEnv("GITHUB_SHA"), outcome: "running", commands, scope: "Explicitly opt-in js-string-values primitive: feature-on normal API oracle and default/feature-on tests+full Clippy; no grammar/closed-owner/native/default adoption or performance credit", budget: { started, deadlineAtMs, workMinutes: 31, jobMinutes: 40, reserveMinutes: 9 } };
  const save = (): void => writeJson(join(out, `${phase}-receipt.json`), receipt, true);
  const command = (label: string, argv: readonly string[], env = process.env) => retainedCommand(out, `${phase}-${label}`, argv, { cwd: source, env, deadlineAtMs }, (row) => { commands.push(row); save(); });
  const checked = (label: string, argv: readonly string[], env = process.env): string => { const row = command(label, argv, env); assert.equal(row.status, 0, `${label}: ${row.stderr.slice(-6000)}`); return row.stdout; };
  const git = (label: string, argv: string[], env = process.env): string => checked(label, ["git", ...argv], env);
  try {
    assert.equal(process.version, "v24.14.0");
    assert.equal(git("head", ["rev-parse", "HEAD"]).trim(), SOURCE); assert.equal(git("tree", ["rev-parse", "HEAD^{tree}"]).trim(), PLAN.sourceTree);
    assert.equal(git("base-tree", ["rev-parse", `${BASE}^{tree}`]).trim(), PLAN.baseTree); git("parent", ["merge-base", "--is-ancestor", BASE, SOURCE]);
    assert.equal(git("clean", ["status", "--porcelain=v1", "--untracked-files=all"]), "");
    const expected = array(PLAN.rows).map(object), paths = expected.map((row) => string(row.path));
    assert.equal(paths.length, 13); assert.deepEqual(git("paths", ["diff", "--name-only", "-z", BASE, SOURCE]).split("\0").filter(Boolean).sort(), [...paths].sort());
    receipt.sourceFiles = expected.map((row, i) => { const path = string(row.path); if (row.beforeSha256 === null) { assert.equal(path, "davinci/vize_l0/src/js_string/value.rs"); const absent = command(`base-absent-${i}`, ["git", "cat-file", "-e", `${BASE}:${path}`]); assert.equal(absent.status, 128); } else { assert.equal(sha256(git(`base-${i}`, ["show", `${BASE}:${path}`])), row.beforeSha256); } const after = git(`head-${i}`, ["show", `${SOURCE}:${path}`]); assert.equal(sha256(after), row.sha256); assert.equal(sha256(readFileSync(join(source, path))), row.sha256); const retained = join(out, "source", path); mkdirSync(dirname(retained), { recursive: true }); writeFileSync(retained, after); return row; });
    const entries = (ref: string, label: string) => git(label, ["ls-tree", "-r", "-z", ref]).split("\0").filter(Boolean).map((row) => { const at = row.indexOf("\t"); assert(at > 0); return { header: row.slice(0, at), path: row.slice(at + 1) }; });
    const a = entries(BASE, "base-entries"), b = entries(SOURCE, "head-entries"), isLock = (path: string) => /^(?:Cargo\.lock|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|npm-shrinkwrap\.json)$/u.test(basename(path));
    const locks = b.filter((row) => isLock(row.path)), manifests = b.filter((row) => basename(row.path) === "Cargo.toml"); assert.equal(locks.length, 48); assert.equal(manifests.length, 77);
    assert.deepEqual(locks, a.filter((row) => isLock(row.path))); assert.deepEqual(manifests.filter((row) => row.path !== "davinci/vize_l0/Cargo.toml"), a.filter((row) => basename(row.path) === "Cargo.toml" && row.path !== "davinci/vize_l0/Cargo.toml"));
    const l0Manifest = readFileSync(join(source, "davinci/vize_l0/Cargo.toml"), "utf8");
    const featureBlock = "[features]\n# Borrowed semantic JavaScript text, including exact unpaired UTF-16 units.\n# Opt-in only; existing compiler and linter products keep their default code.\njs-string-values = []\n";
    assert(l0Manifest.includes(featureBlock)); assert.equal(l0Manifest.replace(featureBlock, "[features]\n"), git("base-l0-manifest", ["show", `${BASE}:davinci/vize_l0/Cargo.toml`]));
    const patch = git("patch", ["diff", "--binary", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", "--diff-algorithm=myers", BASE, SOURCE]); assert.equal(sha256(patch), PLAN.patchSha256);
    const patchPath = join(out, `${phase}.patch`); writeFileSync(patchPath, patch);
    const index = join(mkdtempSync(join(out, `${phase}-inverse-`)), "index"), indexEnv = { ...process.env, GIT_INDEX_FILE: index };
    git("inverse-read", ["read-tree", SOURCE], indexEnv); git("inverse-apply", ["apply", "--cached", "--reverse", "--binary", patchPath], indexEnv); assert.equal(git("inverse-tree", ["write-tree"], indexEnv).trim(), PLAN.baseTree);
    receipt.sourceProof = { locks, manifests, planSha256: sha256(PLAN_BYTES), publicApiSha256: sha256(PUBLIC_SOURCE), inverseIndexSha256: sha256(readFileSync(index)), patchSha256: sha256(patch) }; save();
    if (phase === "preflight") { receipt.outcome = "passed"; return; }
    assert.equal(process.platform, "linux"); assert.equal(process.arch, "x64");
    const target = join(requiredEnv("RUNNER_TEMP"), "js-string-correctness-target"); assertFreshTarget(target);
    const env: NodeJS.ProcessEnv = { ...process.env, CARGO_TARGET_DIR: target, CARGO_BUILD_JOBS: "2", CARGO_INCREMENTAL: "0" };
    for (const key of ["RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "RUSTC_WRAPPER"]) assert.equal(env[key] ?? "", "");
    assert.deepEqual(Object.keys(env).filter((key) => key.startsWith("CARGO_PROFILE_")), []);
    receipt.rustc = checked("rustc-version", ["rustc", "-Vv"], env); receipt.cargo = checked("cargo-version", ["cargo", "-V"], env);
    const parseRows = (stdout: string): JsonObject[] => stdout.split(/\r?\n/u).filter(Boolean).map((row) => object(parseJson(row)));
    const normalArgv = ["cargo", "build", "--locked", "--release", "-p", "vize_l0", "--features", "js-string-values", "--lib", "--message-format=json-render-diagnostics"];
    const normal = parseRows(checked("normal-build", normalArgv, env));
    const libraries = normal.filter((row) => row.reason === "compiler-artifact" && object(row.target).name === "vize_l0"); assert.equal(libraries.length, 1); const library = libraries[0]; assert(library);
    assert.equal(library.manifest_path, join(source, "davinci/vize_l0/Cargo.toml")); assert.equal(object(library.profile).test, false); assert.equal(object(library.profile).opt_level, "3"); assert.equal(object(library.profile).debug_assertions, false); assert.deepEqual(library.features, ["default", "js-string-values"]); assert.equal(library.fresh, false); assert.deepEqual(object(library.target).kind, ["lib"]);
    const deps = normal.filter((row) => row.reason === "compiler-artifact").flatMap((row) => array(row.filenames).map(string).filter((path) => /\.(?:rlib|rmeta|so)$/u.test(path)).map((path) => ({ path, sha256: sha256(readFileSync(path)), packageId: row.package_id, features: row.features, profile: row.profile })));
    const search = [...new Set(deps.map((row) => dirname(row.path)))].sort(); assert(search.length > 0);
    const linkedPaths = [...new Set(normal.filter((row) => row.reason === "build-script-executed").flatMap((row) => array(row.linked_paths).map(string)))];
    const rlib = (name: string): string => { const rows = normal.filter((row) => row.reason === "compiler-artifact" && object(row.target).name === name && object(row.profile).test === false); assert.equal(rows.length, 1, name); const row = rows[0]; assert(row); const files = array(row.filenames).map(string).filter((path) => path.endsWith(".rlib")); assert.equal(files.length, 1); const path = files[0]; assert(path); return path; };
    const l0 = rlib("vize_l0"), json = rlib("serde_json"), api = join(out, "public-api.rs"), binary = join(out, "public-api"); writeFileSync(api, PUBLIC_SOURCE);
    copyFileSync(l0, join(out, "normal-vize-l0.rlib"), constants.COPYFILE_EXCL);
    receipt.normalLibrary = { argv: normalArgv, library, deps, search, linkedPaths }; save();
    checked("public-link", ["rustc", "--edition=2024", "-C", "opt-level=3", "-C", "lto=fat", "-C", "codegen-units=1", "-C", "debug-assertions=off", "--crate-name", "js_string_public_api", "--extern", `vize_l0=${l0}`, "--extern", `serde_json=${json}`, ...search.flatMap((path) => ["-L", `dependency=${path}`]), ...linkedPaths.flatMap((path) => ["-L", path]), api, "-o", binary], env);
    const apiOutput = checked("public-run", [binary], env); receipt.publicApi = { actualCodeUnits: validateOracle(apiOutput), executableSha256: sha256(readFileSync(binary)), sourceSha256: sha256(PUBLIC_SOURCE), normalLibraryBeforeTests: true }; save();
    const runs: unknown[] = []; receipt.tests = runs;
    const clippies: unknown[] = []; receipt.clippy = clippies;
    for (const featureEnabled of [false, true]) {
      const mode = featureEnabled ? "feature-on" : "default";
      const features = featureEnabled ? ["default", "js-string-values"] : ["default"];
      const featureArgs = featureEnabled ? ["--features", "js-string-values"] : [];
      const testArgv = ["cargo", "test", "--locked", "--profile", "ci-opt", "-p", "vize_l0", ...featureArgs, "--lib", ...INTEGRATIONS.flatMap((name) => ["--test", name]), "--no-run", "--message-format=json-render-diagnostics"];
      const tests = parseRows(checked(`${mode}-test-build`, testArgv, env)).filter((row) => row.reason === "compiler-artifact" && row.executable !== null && string(row.package_id).startsWith("path+" + pathToFileURL(join(source, "davinci/vize_l0")).href + "#"));
      assert.equal(tests.length, 5); assert.deepEqual(tests.map((row) => string(object(row.target).name)).sort(), ["vize_l0", ...INTEGRATIONS].sort());
      for (const [i, row] of tests.entries()) {
        assert.equal(object(row.profile).test, true); assert.equal(object(row.profile).debug_assertions, false); assert.equal(object(row.profile).opt_level, "3"); assert.deepEqual(row.features, features);
        const executable = string(row.executable), list = checked(`${mode}-test-list-${i}`, [executable, "--list"], env);
        const oraclePath = join(out, `${mode}-unit-oracle-${i}.json`);
        const stdout = checked(`${mode}-test-run-${i}`, [executable, "--test-threads=1", "--show-output"], { ...env, VIZE_JS_STRING_OUTPUT: oraclePath });
        const result = validateTestRun(list, stdout);
        if (object(row.target).name === "vize_l0") {
          validateFeatureTests(result.listed, featureEnabled);
          assert.equal(result.passed, featureEnabled ? 396 : 393);
          if (featureEnabled) { assert(existsSync(oraclePath)); const unitRows = array(parseJson(readFileSync(oraclePath, "utf8"))).map((raw) => { const r = object(raw); return { id: r.id, literal: r.literal }; }); assert.equal(validateOracle(JSON.stringify(unitRows)), 65545); }
          else assert(!existsSync(oraclePath), "feature-only oracle must not execute in the default suite");
        }
        runs.push({ mode, artifact: row, executableSha256: sha256(readFileSync(executable)), ...result }); save();
      }
      for (const dependency of deps) assert.equal(sha256(readFileSync(dependency.path)), dependency.sha256);
      const clippy = ["cargo", "clippy", "--locked", "--profile", "ci-opt", "-p", "vize_l0", ...featureArgs, "--lib", "--tests", "--", "-D", "warnings"];
      checked(`${mode}-clippy`, clippy, env); clippies.push({ mode, argv: clippy, passed: true }); save();
    }
    assert.equal(runs.length, 10); assert.equal(clippies.length, 2);
    assert.equal(git("clean-after", ["status", "--porcelain=v1", "--untracked-files=all"]), ""); assert.equal(git("head-after", ["rev-parse", "HEAD"]).trim(), SOURCE);
    receipt.outcome = "passed";
  } catch (error: unknown) { receipt.outcome = "failed"; receipt.failure = error instanceof Error ? { message: error.message, stack: error.stack } : String(error); throw error; }
  finally { save(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
