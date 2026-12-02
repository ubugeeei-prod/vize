/** Exact-source, fail-first correctness runner. No Cargo is used in plan-only mode. */
import { createHash } from "node:crypto";
import { closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { invariant, ownerFences, parsePlan, safeRelative, validateEvidence, verifyLock } from "./l3-production-evidence.mts";
import type { CasePlan, Lane, PlanCommand } from "./l3-production-evidence.mts";

const driverDir = dirname(fileURLToPath(import.meta.url));
const planPath = join(driverDir, "l3-production-plan.json");
function sha(bytes: Uint8Array | string): string { return createHash("sha256").update(bytes).digest("hex"); }
function json(path: string, value: unknown): void { writeFileSync(path, JSON.stringify(value, null, 2) + "\n"); }
function message(error: unknown): string { return error instanceof Error ? error.stack ?? error.message : String(error); }
function git(source: string, argv: string[]): Buffer {
  const result = spawnSync("git", ["-C", source, ...argv], { encoding: null, maxBuffer: 256 * 1024 * 1024 });
  invariant(result.error === undefined && result.status === 0, `git ${argv.join(" ")} failed: ${result.stderr?.toString() ?? result.error?.message ?? result.signal}`);
  return result.stdout;
}
function textGit(source: string, argv: string[]): string { return git(source, argv).toString("utf8").trim(); }
function plainFile(path: string): Buffer {
  invariant(lstatSync(path).isFile() && !lstatSync(path).isSymbolicLink(), `source must be a physical regular file: ${path}`);
  return readFileSync(path);
}
function verifySource(plan: CasePlan, lane: Lane, source: string, artifacts: string): void {
  const head = textGit(source, ["rev-parse", "HEAD"]);
  const status = git(source, ["status", "--porcelain=v1", "--untracked-files=no"]).toString("utf8");
  const receiptPath = join(artifacts, "source-receipt.json");
  json(receiptPath, { schema: "vize.l3-production-source-receipt.v1", lane, expectedHead: plan.refs[lane], actualHead: head, trackedStatus: status, verified: false });
  invariant(head === plan.refs[lane], "physical source HEAD differs from exact plan ref");
  invariant(status.length === 0, "tracked source is dirty");
  const lock = plainFile(join(source, "Cargo.lock"));
  copyFileSync(join(source, "Cargo.lock"), join(artifacts, "Cargo.lock"));
  invariant(lock.equals(git(source, ["show", `${head}:Cargo.lock`])), "physical lock differs from pinned source");
  const dependency = verifyLock(lock.toString("utf8"));
  const pins: unknown[] = [];
  for (const pin of plan.sourceFiles) {
    const candidateBlob = textGit(source, ["rev-parse", `${plan.refs.candidate}:${pin.path}`]);
    const candidateBytes = git(source, ["show", `${plan.refs.candidate}:${pin.path}`]);
    invariant(candidateBlob === pin.gitBlob && sha(candidateBytes) === pin.sha256, `candidate source pin mismatch: ${pin.path}`);
    const tree = git(source, ["ls-tree", "-z", "--full-tree", head, "--", pin.path]);
    if (tree.length === 0) {
      invariant(lane === "baseline" && !existsSync(join(source, pin.path)), `unexpected untracked candidate-only source at baseline: ${pin.path}`);
      pins.push({ path: pin.path, candidateGitBlob: pin.gitBlob, candidateSha256: pin.sha256, physicalLaneFile: "absent from baseline" });
    } else {
      const expected = git(source, ["show", `${head}:${pin.path}`]);
      const actual = plainFile(join(source, pin.path));
      invariant(actual.equals(expected), `physical source bytes differ from pinned lane: ${pin.path}`);
      pins.push({ path: pin.path, candidateGitBlob: pin.gitBlob, candidateSha256: pin.sha256, laneGitBlob: textGit(source, ["rev-parse", `${head}:${pin.path}`]), physicalSha256: sha(actual) });
    }
  }
  for (const command of plan.lanes[lane].commands) {
    if (command.kind !== "doc") continue;
    invariant(command.requiredSource !== undefined && command.requiredOwner !== undefined, "doc source/owner missing");
    const fences = ownerFences(plainFile(join(source, command.requiredSource)).toString("utf8"), command.requiredOwner);
    invariant(fences.length === command.sourceFenceCount && fences.filter(kind => kind.startsWith("compile_fail")).length === command.compileFailFenceCount, `owning source doctest fences changed: ${command.id}`);
  }
  const toolchain = plainFile(join(source, "rust-toolchain.toml"));
  invariant(toolchain.equals(git(source, ["show", `${head}:rust-toolchain.toml`])) && /^channel = "1\.100\.0"$/m.test(toolchain.toString("utf8")), "source toolchain is not pinned1.100.0");
  json(receiptPath, { schema: "vize.l3-production-source-receipt.v1", lane, expectedHead: plan.refs[lane], actualHead: head, trackedStatus: status, verified: true, files: pins, lock: { sha256: sha(lock), gitBlob: textGit(source, ["rev-parse", `${head}:Cargo.lock`]), ...dependency }, toolchainSha256: sha(toolchain) });
}
interface CorpusFile { path: string; mode: string; oid: string }
function corpusFiles(source: string, revision: string): CorpusFile[] {
  const result: CorpusFile[] = [];
  for (const row of git(source, ["ls-tree", "-r", "-z", "--full-tree", revision]).toString("utf8").split("\0")) {
    if (row.length === 0) continue;
    const match = /^([0-7]+) blob ([a-f0-9]{40})\t(.+)$/.exec(row);
    if (match === null) continue;
    const path = match[3], mode = match[1], oid = match[2];
    invariant(path !== undefined && mode !== undefined && oid !== undefined, "malformed corpus tree row");
    if (path.endsWith(".vue")) { invariant(mode === "100644" || mode === "100755", "tracked Vue symlink is not permitted"); result.push({ path: safeRelative(path), mode, oid }); }
  }
  return result.sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
}
function vector(files: CorpusFile[]): Buffer { return Buffer.from(files.map(row => `${row.path}\0${row.mode}\0${row.oid}\n`).join("")); }
function prepareCorpus(plan: CasePlan, source: string, artifacts: string): { l3SmokeRoot: string; observedNulManifest: string } {
  const files = corpusFiles(source, plan.refs.candidate);
  invariant(files.length === plan.corpus.exactTrackedVueFiles && sha(vector(files)) === plan.corpus.trackedGitObjectVectorSha256, "tracked corpus count/object vector changed");
  const nul = Buffer.from(files.map(row => row.path + "\0").join(""));
  invariant(sha(nul) === plan.corpus.selectionNulSha256, "tracked corpus NUL manifest changed");
  invariant(git(source, ["ls-files", "-z", "--", "*.vue"]).equals(nul), "physical tracked Vue inventory differs from plan");
  for (const revision of [plan.refs.repair, plan.refs.baseline, plan.refs.candidate]) invariant(vector(corpusFiles(source, revision)).equals(vector(files)), "corpus selection/blobs differ across pinned refs");
  const corpusDir = join(artifacts, "corpus"); mkdirSync(corpusDir);
  const l3SmokeRoot = join(corpusDir, "l3-tracked-smoke"); mkdirSync(l3SmokeRoot);
  const observedNulManifest = join(corpusDir, "observed-tracked-vue.nul");
  const copied = [];
  for (const file of files) {
    const expected = git(source, ["cat-file", "blob", file.oid]);
    const actual = plainFile(join(source, file.path));
    invariant(actual.equals(expected), `tracked corpus bytes differ or are absent: ${file.path}`);
    const destination = join(l3SmokeRoot, file.path); mkdirSync(dirname(destination), { recursive: true }); writeFileSync(destination, actual, { flag: "wx" });
    copied.push({ path: file.path, gitBlob: file.oid, sha256: sha(actual) });
  }
  writeFileSync(observedNulManifest, nul, { flag: "wx" });
  json(join(corpusDir, "receipt.json"), { schema: "vize.l3-production-corpus-receipt.v1", scope: "bounded tracked smoke", closureEvidence: false, files: copied.length, selectionNulSha256: sha(nul), trackedGitObjectVectorSha256: sha(vector(files)), l3SmokeRoot, observedNulManifest, copied });
  return { l3SmokeRoot, observedNulManifest };
}
function runCommand(command: PlanCommand, source: string, artifacts: string, corpus: { l3SmokeRoot: string; observedNulManifest: string }): unknown {
  const directory = join(artifacts, "commands", command.id); mkdirSync(directory);
  const overrides: Record<string, string> = { CARGO_TERM_COLOR: "never", RUSTUP_TOOLCHAIN: "1.100.0" };
  for (const [name, token] of Object.entries(command.requiredEnv)) {
    if (token === "@corpus.l3SmokeRoot") overrides[name] = corpus.l3SmokeRoot;
    else if (token === "@corpus.observedNulManifest") overrides[name] = corpus.observedNulManifest;
    else throw new Error(`unresolved environment token: ${token}`);
  }
  const env = { ...process.env, ...overrides };
  delete env.VIZE_DAVINCI_DIFFERENTIAL_CORPUS;
  delete env.VIZE_TEMPLATE_PASS_INPUTS;
  delete env.VIZE_DAVINCI_DIFFERENTIAL_CORPUS_SHARD;
  delete env.VIZE_DAVINCI_DIFFERENTIAL_CORPUS_SHARD_VECTOR;
  Object.assign(env, overrides);
  const invocation = { schema: "vize.l3-production-invocation.v1", id: command.id, kind: command.kind, cwd: source, argv: command.argv, envOverrides: overrides, removedAmbientCorpusEnv: true, startedAt: new Date().toISOString() };
  json(join(directory, "invocation.json"), invocation);
  const stdoutPath = join(directory, "stdout.log"), stderrPath = join(directory, "stderr.log");
  const stdout = openSync(stdoutPath, "wx"), stderr = openSync(stderrPath, "wx");
  const executable = command.argv[0]; invariant(executable !== undefined, "empty command argv");
  let status: { exitCode: number | null; signal: string | null; spawnError: string | null; finishedAt: string } | undefined;
  try {
    const execution = spawnSync(executable, command.argv.slice(1), { cwd: source, env, stdio: ["ignore", stdout, stderr] });
    status = { exitCode: execution.status, signal: execution.signal, spawnError: execution.error?.message ?? null, finishedAt: new Date().toISOString() };
  } catch (error) {
    status = { exitCode: null, signal: null, spawnError: message(error), finishedAt: new Date().toISOString() };
  } finally { closeSync(stdout); closeSync(stderr); }
  invariant(status !== undefined, "missing subprocess status");
  json(join(directory, "status.json"), status);
  try {
    invariant(status.exitCode === 0 && status.signal === null && status.spawnError === null, `command ${command.id} failed; raw outputs retained`);
    const evidence = validateEvidence(command, readFileSync(stdoutPath, "utf8"), readFileSync(stderrPath, "utf8"));
    const result = { id: command.id, kind: command.kind, accepted: true, ...evidence };
    json(join(directory, "evidence.json"), result); return result;
  } catch (error) {
    json(join(directory, "evidence.json"), { id: command.id, kind: command.kind, accepted: false, error: message(error) }); throw error;
  }
}
function copyDriver(artifacts: string): void {
  const directory = join(artifacts, "driver"); mkdirSync(directory);
  const copies: { name: string; sha256: string }[] = [];
  for (const name of ["l3-production-runner.mts", "l3-production-evidence.mts", "l3-production-evidence.test.mts", "l3-production-plan.json"]) {
    const bytes = plainFile(join(driverDir, name)); writeFileSync(join(directory, name), bytes, { flag: "wx" }); copies.push({ name, sha256: sha(bytes) });
  }
  json(join(directory, "receipt.json"), { schema: "vize.l3-production-driver-receipt.v1", driverHead: textGit(driverDir, ["rev-parse", "HEAD"]), node: process.version, platform: process.platform, arch: process.arch, files: copies });
}
export function main(argv: string[]): void {
  if (argv.length === 1 && argv[0] === "--verify-plan-only") {
    const value: unknown = JSON.parse(readFileSync(planPath, "utf8")); const plan = parsePlan(value);
    console.log(JSON.stringify({ verifiedPlanOnly: true, planSha256: sha(readFileSync(planPath)), refs: plan.refs, commands: { baseline: plan.lanes.baseline.commands.length, candidate: plan.lanes.candidate.commands.length }, rustExecuted: false })); return;
  }
  const [lane, sourceArgument, artifactArgument] = argv;
  invariant(argv.length === 3 && (lane === "baseline" || lane === "candidate") && sourceArgument !== undefined && artifactArgument !== undefined, "usage: l3-production-runner.mts <baseline|candidate> <source-root> <new-artifact-root> | --verify-plan-only");
  const source = realpathSync(sourceArgument);
  const requested = resolve(artifactArgument), parent = realpathSync(dirname(requested));
  const artifacts = join(parent, basename(requested));
  const distance = relative(source, artifacts);
  invariant(distance === ".." || distance.startsWith("../") || isAbsolute(distance), "artifact directory must be outside source root");
  mkdirSync(artifacts); // Deliberately exclusive: never overwrite a previous run.
  let activeCommand: string | null = null;
  try {
    copyDriver(artifacts);
    const value: unknown = JSON.parse(readFileSync(planPath, "utf8")); const plan = parsePlan(value);
    invariant(process.platform === "linux" && process.arch === "x64", "runtime host must be x86_64 Linux; no local Rust execution authorized");
    verifySource(plan, lane, source, artifacts);
    const corpus = prepareCorpus(plan, source, artifacts);
    mkdirSync(join(artifacts, "commands")); const results: unknown[] = [];
    for (const command of plan.lanes[lane].commands) { activeCommand = command.id; results.push(runCommand(command, source, artifacts, corpus)); }
    invariant(textGit(source, ["rev-parse", "HEAD"]) === plan.refs[lane] && git(source, ["status", "--porcelain=v1", "--untracked-files=no"]).length === 0, "source changed during qualification");
    json(join(artifacts, "result.json"), { schema: "vize.l3-production-result.v1", lane, sourceHead: plan.refs[lane], planSha256: sha(readFileSync(planPath)), accepted: true, scope: "bounded correctness only", closureEvidence: false, results });
  } catch (error) {
    json(join(artifacts, "result.json"), { schema: "vize.l3-production-result.v1", lane, accepted: false, activeCommand, error: message(error), rawOutputsRetained: true }); throw error;
  }
}
const entry = process.argv[1];
if (entry !== undefined && pathToFileURL(resolve(entry)).href === import.meta.url) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(message(error)); process.exitCode = 1; }
}
