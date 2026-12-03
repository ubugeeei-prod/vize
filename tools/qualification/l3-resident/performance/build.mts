/** One side, two independent shipping release recipes. No benchmark execution. */
import { copyFileSync, existsSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { PerformanceBudget, fileIdentity, realExecutable, requireSuccessfulOutcome, runBounded, saveDurable } from "./runtime.mts";
import { array, equal, integer, parse, record, requireThat, string } from "./guards.mts";
import { controllerIdentity, finishWithinBudget, freshOutput, observeInstrumentation } from "./custody.mts";

export const BASE = "9b4af6523004ea4a5389fd1c1d91ee7dcd4005cb";
export const CANDIDATE = "38a0301aee70bb99fcdc9c063dc24502db2821a6";
const ADAPTERS = [
  { path: "crates/vize_incremental/examples/resident_static_ab/main.rs", sha256: "1025b00f3965f23241ce222dd22f7730fdbad7420c36696e63b6756c53733b53" },
  { path: "crates/vize_incremental/examples/resident_static_ab/witness.rs", sha256: "2de1ef43740ed1b57b8f28c8ee5af172c0d63c0a2bd16a5a926be57d06118399" },
];
const budget = new PerformanceBudget();
const [side, sourceArg, toolsArg, outputArg] = process.argv.slice(2);
requireThat(process.argv.length === 6 && (side === "B" || side === "C"), "usage: build.mts <B|C> <source> <tools> <output>");
const source = realpathSync(string(sourceArg)), tools = realpathSync(string(toolsArg)), output = freshOutput(resolve(string(outputArg)), [source, tools]);
const home = string(process.env.HOME, "actual HOME"), path = string(process.env.PATH, "actual PATH");
const env: Record<string, string> = {
  HOME: home, PATH: path, LANG: "C", LC_ALL: "C", TZ: "UTC",
  CARGO_HOME: process.env.CARGO_HOME ?? join(home, ".cargo"),
  RUSTUP_HOME: process.env.RUSTUP_HOME ?? join(home, ".rustup"),
  CARGO_NET_GIT_FETCH_WITH_CLI: "true", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
  CARGO_BUILD_JOBS: "2", CARGO_INCREMENTAL: "0", CARGO_TERM_COLOR: "never",
  RUSTFLAGS: "-C target-cpu=x86-64", SOURCE_DATE_EPOCH: "1795532544",
};
const github = { run_id: string(process.env.GITHUB_RUN_ID), run_attempt: string(process.env.GITHUB_RUN_ATTEMPT), workflow_sha: string(process.env.GITHUB_SHA) };
let serial = 0;
async function command(argv: string[], extra: Record<string, string> = {}) {
  const prefix = join(output, String(serial++).padStart(3, "0"));
  const result = await runBounded({ argv, cwd: source, env: { ...env, ...extra }, prefix }, budget);
  requireSuccessfulOutcome(result); return result.stdout;
}
requireThat(process.platform === "linux" && process.arch === "x64" && process.version === "v24.14.0", "owning Linux x64 Node24.14.0 required");
equal((await command(["/usr/bin/git", "-C", tools, "rev-parse", "HEAD"])).trim(), github.workflow_sha, "actual controller Git source");
const controller = controllerIdentity(tools), manifest = controller.manifest;
equal(manifest.base, BASE, "frozen baseline"); equal(manifest.candidate, CANDIDATE, "frozen candidate"); equal(manifest.adapters, ADAPTERS, "frozen adapters");
const head = (await command(["/usr/bin/git", "rev-parse", "HEAD"])).trim();
equal(head, side === "B" ? BASE : CANDIDATE, "physical source HEAD");
equal(await command(["/usr/bin/git", "status", "--porcelain"]), "", "clean source before overlay");
for (const adapter of ADAPTERS) {
  equal(fileIdentity(join(tools, adapter.path)).sha256, adapter.sha256, "closed adapter bytes");
  if (side === "B") { mkdirSync(dirname(join(source, adapter.path)), { recursive: true }); copyFileSync(join(tools, adapter.path), join(source, adapter.path)); }
  equal(fileIdentity(join(source, adapter.path)).sha256, adapter.sha256, "actual example bytes");
}
const status = await command(["/usr/bin/git", "status", "--porcelain", "--untracked-files=all"]);
equal(status, side === "B" ? ADAPTERS.map(file => `?? ${file.path}\n`).join("") : "", "only declared baseline observer overlay");
const rustup = realpathSync(join(env.CARGO_HOME ?? "", "bin/rustup"));
const cargo = realpathSync((await command([rustup, "which", "cargo"])).trim());
const rustc = realpathSync((await command([rustup, "which", "rustc"])).trim());
const rustVersion = await command([rustc, "-Vv"]), cargoVersion = await command([cargo, "-Vv"]);
requireThat(/^rustc 1\.100\.0 /mu.test(rustVersion) && /host: x86_64-unknown-linux-gnu/mu.test(rustVersion), "actual pinned compiler required");
requireThat(/^cargo 1\.100\.0 /mu.test(cargoVersion), "actual pinned Cargo required");
const identities = { node: realExecutable(realpathSync(process.execPath)), cargo: realExecutable(cargo), rustc: realExecutable(rustc) };
const locks = ["Cargo.lock", "crates/vize_incremental/providers/graph/Cargo.lock"].map(file => ({ path: file, ...fileIdentity(join(source, file)) }));
const instrumentation = await observeInstrumentation(command);
saveDurable(join(output, "source.json"), JSON.stringify({ schema: "vize.resident-build-source.v1", side, head, tree: (await command(["/usr/bin/git", "rev-parse", "HEAD^{tree}"])).trim(), status, adapters: ADAPTERS, locks, identities, instrumentation, rustVersion, cargoVersion, env, github, controller_manifest: controller.identity }));
const images = [];
for (const flavor of ["normal", "instruction"]) {
  const features = "resident-template-passes" + (flavor === "instruction" ? ",davinci_harness/instruction-counts" : "");
  const target = join(output, `disposable-${flavor}`); requireThat(!existsSync(target), "fresh target required");
  const targetEnv = { CARGO_TARGET_DIR: target, RUSTC: rustc };
  const metadata = await command([cargo, "metadata", "--locked", "--format-version", "1", "--filter-platform", "x86_64-unknown-linux-gnu", "--features", `vize_incremental/resident-template-passes${flavor === "instruction" ? ",davinci_harness/instruction-counts" : ""}`], targetEnv);
  const graph = record(parse(metadata), "complete Cargo metadata"); array(graph.packages); record(graph.resolve);
  saveDurable(join(output, `${flavor}.metadata.json`), metadata);
  const cargoText = await command([cargo, "build", "--locked", "--release", "-p", "vize_incremental", "--features", features, "--example", "resident_static_ab", "--message-format=json-render-diagnostics"], targetEnv);
  const events = cargoText.trimEnd().split("\n").map(line => record(parse(line), "Cargo event"));
  const artifacts = events.filter(event => event.reason === "compiler-artifact");
  const examples = artifacts.filter(event => record(event.target).name === "resident_static_ab" && array(record(event.target).kind).includes("example"));
  requireThat(examples.length === 1, "one actual example compiler artifact required");
  const artifact = record(examples[0]), artifactFeatures = array(artifact.features);
  requireThat(artifact.fresh === false && artifactFeatures.includes("resident-template-passes"), "fresh actual resident build required");
  equal(artifact.executable, join(target, "release/examples/resident_static_ab"), "actual Cargo ELF path");
  const profile = record(artifact.profile); requireThat(profile.opt_level === "3" && profile.debug_assertions === false && profile.overflow_checks === false && profile.test === false, "shipping release artifact profile required");
  const harness = artifacts.filter(event => record(event.target).name === "davinci_harness");
  requireThat(harness.length === 1, "one actual harness feature receipt required");
  equal(array(record(harness[0]).features).includes("instruction-counts"), flavor === "instruction", "actual instruction feature closure");
  const owner = artifacts.filter(event => record(event.target).name === "vize_l3");
  // Croquis already links ordinary L3 on the baseline. Selection is the actual
  // feature plus the pinned resident cursor, never mere library presence.
  equal(owner.length, 1, "one actual L3 library feature receipt");
  const selected = array(record(owner[0]).features);
  equal(selected.includes("template-queries"), side === "C", "actual shared query provider feature");
  requireThat(!selected.includes("static-hoist-decisions") && !selected.includes("client-server-decisions"), "no extra native target columns");
  const finished = events.filter(event => event.reason === "build-finished"); requireThat(finished.length === 1 && record(finished[0]).success === true, "actual Cargo completion required");
  const executable = realExecutable(string(artifact.executable));
  requireThat(executable.header_hex.startsWith("7f454c46020101"), "actual Linux ELF64 required");
  const retained = join(output, `${side}-${flavor}.elf`); copyFileSync(executable.path, retained);
  const retainedIdentity = realExecutable(retained); equal(retainedIdentity.sha256, executable.sha256, "retained executable bytes");
  equal(locks, locks.map(lock => ({ path: lock.path, ...fileIdentity(join(source, lock.path)) })), "locks unchanged after actual recipe");
  const receipt = { side, flavor, features, profile: "release", target: "x86_64-unknown-linux-gnu", artifact, harness: harness[0], owner, executable, retained: retainedIdentity, metadata: fileIdentity(join(output, `${flavor}.metadata.json`)), cargo_events: artifacts.length };
  saveDurable(join(output, `${flavor}.image.json`), JSON.stringify(receipt)); images.push(receipt);
  // The authenticated ELF, full metadata, Cargo JSON and raw command receipts are
  // retained before removing ONLY this recipe's disposable completed target.
  equal(fileIdentity(executable.path).sha256, retainedIdentity.sha256, "physical completed target before cleanup");
  requireThat(target.startsWith(output + "/disposable-") && realpathSync(target) === target, "owned disposable target only"); rmSync(target, { recursive: true });
  saveDurable(join(output, `${flavor}.cleanup.json`), JSON.stringify({ target, retained: retainedIdentity, removed: !existsSync(target) }));
}
equal(await observeInstrumentation(command), instrumentation, "build headers/package/tool unchanged after both recipes");
equal(await command(["/usr/bin/git", "status", "--porcelain", "--untracked-files=all"]), status, "final source unchanged");
for (const image of images) equal(realExecutable(image.retained.path), image.retained, "final retained image unchanged");
saveDurable(join(output, "complete.json"), JSON.stringify({ schema: "vize.resident-build-complete.v1", side, head, images, commands: integer(serial, "command count", 1), performance_measurements: 0, github }));
equal(controllerIdentity(tools).identity, controller.identity, "controller unchanged after final build retention");
finishWithinBudget(budget, output);
