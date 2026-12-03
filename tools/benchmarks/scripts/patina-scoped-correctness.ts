import assert from "node:assert/strict";
import { constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { array, cargoArtifacts, executableArtifact, number, object, parseJson, requiredEnv, sha256, string, writeJson } from "./patina-profile-support.ts";
import type { JsonObject } from "./patina-profile-support.ts";
import { assertFreshTarget, retainedCommand } from "./patina-command.ts";
import type { CommandEvidence } from "./patina-command.ts";
// Reuse the already source-reviewed primary byte/line/highlight validator.
// Its old product main is entry-guarded and is never called by this controller.
import { validateNegative } from "./l2-text-custody.ts";

const SOURCE = "072242bd3667a14222fa29b2bc9e3fe5187cd073";
const SOURCE_TREE = "96a6fa3f879353f6888f64b4906e88d53f61452c";
const BASE = "16a3bd8173edcadf3d5ee1dafc941ee6b8b86b45";
const BASE_TREE = "40d30b12d40370c328a9ff6886019a7c80d53fb1";
const PLAN_SHA = "dd129195c14151256ff77f5712b4de69cc3d2667dba3626d28c1e172228679e9";
const CHANGED = ["crates/vize_patina/src/linter/engine.rs", "crates/vize_patina/src/linter/engine/markup.rs", "crates/vize_patina/src/linter/engine/sfc/facade.rs", "crates/vize_patina/src/linter/engine/tsrx.rs", "crates/vize_patina/src/linter/engine/tsrx/prepared.rs", "crates/vize_patina/src/markup/batch.rs", "crates/vize_patina/src/markup/batch/scoped_tests.rs"];
const PRESERVED = ["crates/vize_patina/benches/davinci_markup.rs", "tools/benchmarks/crates/davinci_harness/src/stage.rs", "tools/benchmarks/crates/davinci_harness/src/instruction.rs", "tools/benchmarks/crates/davinci_harness/src/lib.rs", "tools/benchmarks/scripts/instruction-counts-lib.mjs", "tests/tooling/level-instruction-counts.test.mjs", "crates/vize_patina/src/linter/engine/sfc/facade/tests/callback_order.rs"];
const DRIVER_FILES = ["tools/benchmarks/scripts/patina-scoped-correctness.ts", "tools/benchmarks/scripts/patina-scoped-correctness-contracts.json", "tools/benchmarks/scripts/patina-scoped-correctness-tsconfig.json", "tools/benchmarks/scripts/patina-scoped-budget.ts", "tools/benchmarks/scripts/patina-scoped-budget.test.ts", "tools/benchmarks/scripts/l2-text-custody.ts", "tools/benchmarks/scripts/l2-text-custody-contracts.json", "tools/benchmarks/scripts/fixtures/l2-closed-header-private-0ac-rust-1.100.jsonl", "tools/benchmarks/scripts/patina-command.ts", "tools/benchmarks/scripts/patina-command-worker.ts", "tools/benchmarks/scripts/patina-command-child.ts", "tools/benchmarks/scripts/patina-command.test.ts", "tools/benchmarks/scripts/patina-profile-support.ts", "tools/benchmarks/scripts/patina-profile-support.test.ts", "tools/benchmarks/scripts/l2-text-custody-tsconfig.json", ".github/workflows/patina-entity-correctness.yml", ".github/actions/qualify-patina-observers/action.yml"];
interface Unit { name: string; path: string; sourceSha256: string; bodySha256: string; attributes: string[]; ignored: boolean }
interface Plan { units: Unit[]; positive: { source: string; sha256: string; stdout: string }; negative: { source: string; sha256: string; codes: string[]; message: string; anchors: { context: string; token: string }[] } }
function plan(): Plan {
  const bytes = readFileSync(new URL("./patina-scoped-correctness-contracts.json", import.meta.url));
  assert.equal(sha256(bytes), PLAN_SHA);
  const p = object(parseJson(bytes.toString("utf8"))); assert.equal(p.source, SOURCE); assert.equal(p.sourceTree, SOURCE_TREE); assert.equal(p.base, BASE); assert.equal(p.baseTree, BASE_TREE);
  const units = array(p.units).map((raw) => { const r = object(raw); assert.equal(r.ignored, false); return { name: string(r.name), path: string(r.path), sourceSha256: string(r.sourceSha256), bodySha256: string(r.bodySha256), attributes: array(r.attributes).map(string), ignored: false }; });
  assert.equal(units.length, 11); assert.equal(new Set(units.map((r) => r.name)).size, 11); assert.equal(units.filter((r) => r.name.startsWith("markup::batch::scoped_tests::")).length, 4); assert(units.every((r) => r.attributes.length === 1 && r.attributes[0] === "#[test]"));
  const a = object(p.positive), b = object(p.negative);
  const positive = { source: string(a.source), sha256: string(a.sha256), stdout: string(a.stdout) };
  const negative = { source: string(b.source), sha256: string(b.sha256), codes: array(b.codes).map(string), message: string(b.message), anchors: array(b.anchors).map((raw) => { const r = object(raw); return { context: string(r.context), token: string(r.token) }; }) };
  assert.equal(sha256(positive.source), positive.sha256); assert.equal(sha256(negative.source), negative.sha256); assert.deepEqual(negative.codes, ["E0521"]);
  return { units, positive, negative };
}
function validateBorrow(stderr: string, path: string, source: string, expected: Plan["negative"]): void {
  const rows = stderr.split(/\r?\n/u).filter(Boolean).map((line) => {
    const r = object(parseJson(line));
    return { level: string(r.level), message: string(r.message), code: r.code === null ? null : string(object(r.code).code), spans: array(r.spans).map((raw) => {
      const s = object(raw); assert(typeof s.is_primary === "boolean");
      return { file: string(s.file_name), primary: s.is_primary, byteStart: number(s.byte_start), byteEnd: number(s.byte_end), lineStart: number(s.line_start), lineEnd: number(s.line_end), columnStart: number(s.column_start), columnEnd: number(s.column_end), text: array(s.text).map((raw) => { const t = object(raw); return { text: string(t.text), highlightStart: number(t.highlight_start), highlightEnd: number(t.highlight_end) }; }), raw: s };
    }) };
  });
  assert.equal(rows.filter((r) => r.level === "error" && r.code !== null).length, 1);
  assert.equal(rows.filter((r) => r.level === "error" && r.code === null).length, 1, "one actual terminal diagnostic is mandatory");
  validateNegative(rows, path, source, { ...expected, id: "scoped-borrow-cannot-escape" });
}
function protocolControls(): void {
  const p = plan(), path = "/tmp/exact-scoped-borrow.rs", source = p.negative.source, marker = "escaped = Some(batch);", at = source.indexOf(marker), token = at + marker.indexOf("batch"); assert(at >= 0);
  const span = (start: number, end: number): JsonObject => { const a = source.slice(0, start).split("\n"), b = source.slice(0, end).split("\n"), line = a.length, column = [...(a.at(-1) ?? "")].length + 1, endColumn = [...(b.at(-1) ?? "")].length + 1; assert.equal(line, b.length); return { file_name: path, is_primary: true, byte_start: Buffer.byteLength(source.slice(0, start)), byte_end: Buffer.byteLength(source.slice(0, end)), line_start: line, line_end: line, column_start: column, column_end: endColumn, text: [{ text: source.split("\n")[line - 1] ?? "", highlight_start: column, highlight_end: endColumn }] }; };
  const valid: JsonObject[] = [{ level: "error", message: p.negative.message, code: { code: "E0521" }, spans: [span(token, token + 5)] }, { level: "error", code: null, message: "aborting due to 1 previous error", spans: [] }];
  const encode = (rows: JsonObject[]): string => rows.map((r) => JSON.stringify(r)).join("\n"); validateBorrow(encode(valid), path, source, p.negative);
  const failures: ((r: JsonObject[]) => void)[] = [
    (r) => { r.splice(0, 1); }, (r) => { r.splice(1, 1); }, (r) => { const first = r[0]; assert(first); object(first.code).code = "E0463"; },
    (r) => { const first = r[0]; assert(first); first.message = "unrelated failure"; },
    (r) => { const first = r[0]; assert(first); first.spans = [span(at, at + 7)]; },
    (r) => { const first = r[0]; assert(first); object(array(first.spans)[0]).file_name = "/tmp/foreign.rs"; },
    (r) => { const first = r[0]; assert(first); object(array(first.spans)[0]).byte_start = 0; },
    (r) => { const first = r[0]; assert(first); object(array(object(array(first.spans)[0]).text)[0]).highlight_start = 1; },
    (r) => { const last = r[1]; assert(last); last.message = "aborting due to 2 previous errors"; },
    (r) => { r.push({ level: "error", code: null, message: "unrelated extra error", spans: [] }); },
  ];
  for (const change of failures) { const rows = structuredClone(valid); change(rows); assert.throws(() => validateBorrow(encode(rows), path, source, p.negative)); }
  console.log(`scoped borrow metadata protocol: 1 positive / ${failures.length} negative controls passed; no Rust execution`);
}

async function main(): Promise<void> {
  if (process.argv.includes("--protocol-controls")) { protocolControls(); return; }
  const p = plan(), root = resolve(requiredEnv("GITHUB_WORKSPACE")), source = join(root, "head"), out = join(root, "patina-scoped-correctness");
  const phase = process.argv.includes("--preflight-only") ? "preflight" : "correctness";
  const startedSeconds = Number(requiredEnv("VIZE_QUALIFICATION_STARTED_SECONDS")); assert(Number.isSafeInteger(startedSeconds) && startedSeconds > 0);
  const deadlineAtMs = startedSeconds * 1000 + 31 * 60 * 1000;
  mkdirSync(out, { recursive: true });
  const commands: CommandEvidence[] = [], failures: { stage: string; message: string; stack: string | null }[] = [];
  const receipt: Record<string, unknown> = { scope: "NONMERGE bounded scoped Patina correctness only; no native/text adoption or performance/codegen acceptance", phase, driver: requiredEnv("GITHUB_SHA"), source: SOURCE, base: BASE, outcome: "running", commands, failures, budget: { startedSeconds, deadlineAtMs, workMinutes: 31, originalJobMinutes: 40, reservedCleanupAndArtifactMinutes: 9 } };
  const save = (): void => writeJson(join(out, `${phase}-receipt.json`), receipt, true);
  const command = (label: string, argv: readonly string[], env = process.env) => retainedCommand(out, `${phase}-${label}`, argv, { cwd: source, env, deadlineAtMs }, (record) => { commands.push(record); save(); });
  const checked = (label: string, argv: readonly string[], env = process.env): string => { const r = command(label, argv, env); assert.equal(r.status, 0, `${label}: ${r.stderr.slice(-6000)}`); return r.stdout; };
  const git = (label: string, argv: string[], env = process.env): string => checked(label, ["git", ...argv], env);
  try {
    assert.equal(process.version, "v24.14.0");
    assert.equal(git("source-head", ["rev-parse", "HEAD"]).trim(), SOURCE); assert.equal(git("source-tree", ["rev-parse", "HEAD^{tree}"]).trim(), SOURCE_TREE);
    assert.equal(git("base-tree", ["rev-parse", `${BASE}^{tree}`]).trim(), BASE_TREE); git("source-ancestor", ["merge-base", "--is-ancestor", BASE, SOURCE]);
    assert.equal(git("source-clean-before", ["status", "--porcelain=v1", "--untracked-files=all"]), "");
    const changed = git("source-paths", ["diff", "--name-only", "-z", BASE, SOURCE]).split("\0").filter(Boolean).sort(); assert.deepEqual(changed, [...CHANGED].sort());
    const sourceFiles = CHANGED.map((path, index) => { const bytes = git(`source-file-${index}`, ["show", `${SOURCE}:${path}`]); assert.equal(sha256(readFileSync(join(source, path))), sha256(bytes)); const retained = join(out, "source", path); mkdirSync(dirname(retained), { recursive: true }); writeFileSync(retained, bytes); return { path, sha256: sha256(bytes) }; });
    const preserved = PRESERVED.map((path, index) => { const a = git(`preserved-base-${index}`, ["show", `${BASE}:${path}`]), b = git(`preserved-head-${index}`, ["show", `${SOURCE}:${path}`]); assert.equal(sha256(a), sha256(b), path); assert.equal(sha256(readFileSync(join(source, path))), sha256(b)); return { path, sha256: sha256(b) }; });
    const entries = (revision: string, label: string) => git(label, ["ls-tree", "-r", "-z", revision]).split("\0").filter(Boolean).map((row) => { const at = row.indexOf("\t"); assert(at > 0); const blob = row.slice(0, at).split(" ")[2]; assert(blob); return { path: row.slice(at + 1), blob }; });
    const before = entries(BASE, "base-entries"), after = entries(SOURCE, "head-entries"), lock = (path: string) => /^(?:Cargo\.lock|pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|npm-shrinkwrap\.json)$/u.test(basename(path));
    const locks = after.filter((r) => lock(r.path)), manifests = after.filter((r) => basename(r.path) === "Cargo.toml"); assert.equal(locks.length, 48); assert.equal(manifests.length, 77); assert.deepEqual(locks, before.filter((r) => lock(r.path))); assert.deepEqual(manifests, before.filter((r) => basename(r.path) === "Cargo.toml"));
    const patch = join(out, `${phase}-source.patch`); writeFileSync(patch, git("source-patch", ["diff", "--binary", "--full-index", "--no-renames", "--no-ext-diff", "--no-textconv", "--diff-algorithm=myers", BASE, SOURCE]));
    const index = join(mkdtempSync(join(out, `${phase}-inverse-`)), "index"), inverseEnv = { ...process.env, GIT_INDEX_FILE: index };
    git("inverse-read", ["read-tree", SOURCE], inverseEnv); git("inverse-apply", ["apply", "--cached", "--reverse", "--binary", patch], inverseEnv); const recovered = git("inverse-tree", ["write-tree"], inverseEnv).trim(); assert.equal(recovered, BASE_TREE);
    receipt.sourceProof = { tree: SOURCE_TREE, changed, sourceFiles, preserved, locks, manifests, inverse: { index, recovered, sha256: sha256(readFileSync(index)), patchSha256: sha256(readFileSync(patch)) } };
    const seen = new Set<string>();
    for (const [index, unit] of p.units.entries()) { if (seen.has(unit.path)) continue; seen.add(unit.path); const bytes = git(`unit-source-${index}`, ["show", `${SOURCE}:${unit.path}`]); assert.equal(sha256(bytes), unit.sourceSha256); assert.equal(sha256(readFileSync(join(source, unit.path))), unit.sourceSha256); }
    receipt.contracts = { planSha256: PLAN_SHA, units: p.units, positiveSha256: p.positive.sha256, negativeSha256: p.negative.sha256, expectedCode: "E0521", noIgnoredCredit: true };
    const driverRepo = resolve(dirname(fileURLToPath(import.meta.url)), "../../.."); assert.equal(git("driver-head", ["-C", driverRepo, "rev-parse", "HEAD"]).trim(), receipt.driver);
    receipt.driverFiles = DRIVER_FILES.map((path, index) => { const frozen = git(`driver-file-${index}`, ["-C", driverRepo, "show", `${String(receipt.driver)}:${path}`]); assert.equal(sha256(readFileSync(join(driverRepo, path))), sha256(frozen)); return { path, sha256: sha256(frozen) }; }); save();
    if (phase === "preflight") { receipt.outcome = "passed"; return; }
    assert.equal(process.platform, "linux"); assert.equal(process.arch, "x64");
    const target = join(requiredEnv("RUNNER_TEMP"), "patina-scoped-correctness-target"); assertFreshTarget(target);
    const env: NodeJS.ProcessEnv = { ...process.env, CARGO_TARGET_DIR: target, CARGO_BUILD_JOBS: "2", CARGO_INCREMENTAL: "0" };
    assert.equal(env.RUSTFLAGS ?? "", ""); assert.equal(env.CARGO_ENCODED_RUSTFLAGS ?? "", ""); assert.equal(env.RUSTC_WRAPPER ?? "", ""); assert.deepEqual(Object.keys(env).filter((key) => key.startsWith("CARGO_PROFILE_CI_OPT_")), []);
    receipt.buildEnvironment = { target, initiallyAbsent: true, jobs: 2, incremental: 0, defaultFeatures: [], optionalFeatures: ["retained-tsrx"], normalBeforeUnit: true, positiveAndBorrowBeforeFeatureBuild: true, scope: "ci-opt correctness only; no shipping-profile performance or copy-elision proof" };
    receipt.rustc = checked("rustc-version", ["rustc", "-Vv"]); receipt.cargo = checked("cargo-version", ["cargo", "-V"]); save();
    const rows = (stdout: string): JsonObject[] => stdout.split(/\r?\n/u).filter(Boolean).map((line) => object(parseJson(line)));
    const library = (stdout: string, features: string[]): JsonObject => { const matching = rows(stdout).filter((r) => r.reason === "compiler-artifact" && object(r.target).name === "vize_patina" && object(r.profile).test === false); assert.equal(matching.length, 1); const row = matching[0]; assert(row); assert.equal(row.manifest_path, join(source, "crates/vize_patina/Cargo.toml")); assert(string(row.package_id).startsWith("path+" + pathToFileURL(join(source, "crates/vize_patina")).href + "#")); assert.deepEqual(object(row.target).kind, ["lib"]); assert.equal(object(row.profile).opt_level, "3"); assert.equal(object(row.profile).debug_assertions, false); assert.deepEqual(array(row.features).map(string), features); assert.equal(row.executable, null); return row; };
    const normalArgv = ["cargo", "build", "--locked", "--profile", "ci-opt", "-p", "vize_patina", "--lib", "--message-format=json-render-diagnostics"];
    const normal = checked("normal-default-build", normalArgv, env), rootLibrary = library(normal, []); assert.equal(rootLibrary.fresh, false);
    const dependencies: { packageId: string; target: JsonObject; features: string[]; profile: JsonObject; files: { path: string; retained: string; sha256: string }[] }[] = [];
    const dependencyDirectory = join(out, "normal-dependencies"); mkdirSync(dependencyDirectory);
    for (const [artifactIndex, row] of rows(normal).entries()) {
      if (row.reason !== "compiler-artifact") continue;
      const files = array(row.filenames).map(string).filter((path) => /\.(?:rlib|rmeta|so)$/u.test(path)).map((path, fileIndex) => { const retained = join(dependencyDirectory, `${artifactIndex}-${fileIndex}-${basename(path)}`); copyFileSync(path, retained, constants.COPYFILE_EXCL); const hash = sha256(readFileSync(path)); assert.equal(sha256(readFileSync(retained)), hash); return { path, retained, sha256: hash }; });
      if (files.length) dependencies.push({ packageId: string(row.package_id), target: object(row.target), features: array(row.features).map(string), profile: object(row.profile), files });
    }
    const search = [...new Set(dependencies.flatMap((r) => r.files.map((f) => dirname(f.path))))].sort(); assert(search.length > 0);
    const roots = array(rootLibrary.filenames).map(string).filter((path) => path.endsWith(".rlib")); assert.equal(roots.length, 1); const patina = roots[0]; assert(patina);
    const nativeSearch = [...new Set(rows(normal).filter((r) => r.reason === "build-script-executed").flatMap((r) => array(r.linked_paths).map(string)))].sort();
    const verifyDefault = (): void => { for (const row of dependencies) for (const file of row.files) { assert.equal(sha256(readFileSync(file.path)), file.sha256); assert.equal(sha256(readFileSync(file.retained)), file.sha256); } };
    receipt.normalDefault = { argv: normalArgv, rootLibrary, dependencies, search, nativeSearch }; save(); verifyDefault();
    const controls = join(out, "compiler-controls"); mkdirSync(controls);
    const rustc = ["rustc", "--edition=2024", "-C", "opt-level=3", "-C", "debug-assertions=off", "--error-format=json", "--extern", `vize_patina=${patina}`, ...search.flatMap((path) => ["-L", `dependency=${path}`]), ...nativeSearch.flatMap((path) => ["-L", path])];
    const positiveSource = join(controls, "positive.rs"), positiveBinary = join(controls, "positive"); writeFileSync(positiveSource, p.positive.source);
    checked("positive-compile", [...rustc, "--crate-name", "scoped_positive", positiveSource, "-o", positiveBinary], env);
    assert.equal(checked("positive-execution", [positiveBinary], env), p.positive.stdout); receipt.positive = { executed: true, binary: positiveBinary, sha256: sha256(readFileSync(positiveBinary)), sourceSha256: p.positive.sha256 }; save();
    const negativeSource = join(controls, "negative.rs"), negativeBinary = join(controls, "negative"); writeFileSync(negativeSource, p.negative.source);
    const negative = command("negative-compile", [...rustc, "--crate-name", "scoped_negative", negativeSource, "-o", negativeBinary], env); assert.equal(negative.status, 1); assert(!existsSync(negativeBinary)); validateBorrow(negative.stderr, negativeSource, p.negative.source, p.negative); receipt.negative = { validated: true, expectedCode: "E0521", actualSource: negativeSource, sourceSha256: p.negative.sha256, anchors: p.negative.anchors }; save();
    const unitArgv = ["cargo", "test", "--locked", "--profile", "ci-opt", "-p", "vize_patina", "--lib", "--no-run", "--message-format=json-render-diagnostics"];
    const unitStdout = checked("default-unit-build", unitArgv, env), artifact = executableArtifact(cargoArtifacts(unitStdout), "vize_patina"); assert.equal(artifact.profile.test, true); assert.equal(artifact.profile.opt_level, "3"); assert.equal(artifact.profile.debug_assertions, false); assert.deepEqual(artifact.features, []); assert(artifact.executable);
    const unitBinary = join(out, "patina-scoped-unit-controls"); copyFileSync(artifact.executable, unitBinary, constants.COPYFILE_EXCL); verifyDefault();
    receipt.unitBuild = { argv: unitArgv, artifact, unitBinary, unitBinarySha256: sha256(readFileSync(unitBinary)) }; save();
    const list = checked("unit-list", [unitBinary, "--list"], env), inventory = list.split("\n").filter((line) => line.endsWith(": test")).map((line) => line.slice(0, -6));
    for (const unit of p.units) assert(inventory.includes(unit.name), `compiled unit missing: ${unit.name}`);
    const executed: string[] = []; receipt.executedUnits = executed;
    for (const [index, unit] of p.units.entries()) { const stdout = checked(`unit-${index}`, [unitBinary, "--exact", unit.name, "--show-output", "--test-threads=1"], env); assert.deepEqual([...stdout.matchAll(/^test ([^\n]+) \.\.\. ok$/gm)].map((m) => m[1]), [unit.name]); assert.match(stdout, /1 passed; 0 failed; 0 ignored/u); executed.push(unit.name); save(); }
    assert.equal(executed.length, 11); verifyDefault();
    receipt.defaultNormalPhaseSealed = { beforeClippyAndFeatureBuild: true, dependencyOutputs: dependencies.flatMap((r) => r.files).length, allOriginalAndRetainedHashesRecheckedAfterUnits: true }; save();
    const clippy = ["cargo", "clippy", "--locked", "--profile", "ci-opt", "-p", "vize_patina", "--lib", "--tests", "--", "-D", "warnings"];
    checked("default-clippy", clippy, env); receipt.defaultClippy = { argv: clippy, passed: true }; save();
    const optionalArgv = [...normalArgv.slice(0, -1), "--features", "retained-tsrx", normalArgv.at(-1) ?? ""];
    const optionalStdout = checked("retained-tsrx-normal-build", optionalArgv, env), optional = library(optionalStdout, ["retained-tsrx"]); assert.equal(optional.fresh, false);
    const optionalRoots = array(optional.filenames).map(string).filter((path) => path.endsWith(".rlib")); assert.equal(optionalRoots.length, 1); const optionalPath = optionalRoots[0]; assert(optionalPath);
    const retained = join(out, "retained-tsrx-normal.rlib"); copyFileSync(optionalPath, retained, constants.COPYFILE_EXCL); const optionalHash = sha256(readFileSync(optionalPath)); assert.equal(sha256(readFileSync(retained)), optionalHash);
    receipt.retainedTsrx = { argv: optionalArgv, artifact: optional, path: optionalPath, retained, sha256: optionalHash, defaultArtifactsNeverReusedForLaterControls: true }; save();
    const optionalClippy = ["cargo", "clippy", "--locked", "--profile", "ci-opt", "-p", "vize_patina", "--lib", "--features", "retained-tsrx", "--", "-D", "warnings"];
    checked("retained-tsrx-clippy", optionalClippy, env); receipt.retainedTsrxClippy = { argv: optionalClippy, passed: true };
    assert.equal(sha256(readFileSync(optionalPath)), optionalHash); assert.equal(sha256(readFileSync(retained)), optionalHash);
    for (const row of dependencies) for (const file of row.files) assert.equal(sha256(readFileSync(file.retained)), file.sha256);
    assert.equal(git("source-clean-after", ["status", "--porcelain=v1", "--untracked-files=all"]), ""); assert.equal(git("source-head-after", ["rev-parse", "HEAD"]).trim(), SOURCE);
    receipt.outcome = "passed";
  } catch (error: unknown) { failures.push({ stage: phase, message: error instanceof Error ? error.message : String(error), stack: error instanceof Error ? error.stack ?? null : null }); receipt.outcome = "failed"; throw error; }
  finally { save(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
