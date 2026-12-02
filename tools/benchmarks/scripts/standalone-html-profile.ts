import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import {
  cargoArtifacts, checked, checkoutClean, copyExecutable, executableArtifact,
  htmlMeasurement, median, pairedRatios, readText, requiredEnv, run, sha256, standaloneSlotSource,
  trackedFiles, utf8Input, writeJson,
} from "./patina-profile-support.ts";
import type { BuildReceipt, HtmlMeasurement } from "./patina-profile-support.ts";

type Role = "base" | "head";
interface InputReceipt { path: string; sha256: string }
interface NonStringInput extends InputReceipt { kind: string; decodeError: string }
interface ProcessReceipt { role: Role; group: string; preset: string; pair: number; maxRssKiB: number }
interface FileSummary {
  path: string;
  baseProcessMediansNs: number[];
  headProcessMediansNs: number[];
  pairedRatio: number;
}
interface GroupSummary {
  group: string;
  preset: string;
  files: number;
  baseProcessMediansNs: number[];
  headProcessMediansNs: number[];
  pairedRatio: number;
}

const root = requiredEnv("GITHUB_WORKSPACE");
const out = join(root, "standalone-html-performance");
mkdirSync(out);
const roles: Partial<Record<Role, BuildReceipt>> = {};
const receipt = {
  driver: requiredEnv("GITHUB_SHA"),
  roles,
  processes: [] as ProcessReceipt[],
  nonStringInputs: [] as NonStringInput[],
  syntheticInputs: [] as (InputReceipt & { kind: string })[],
  inputs: [] as InputReceipt[],
  observerSha256: "",
  publicObserverSha256: "",
  timingConsumer: "standalone bench linking the normal cfg(test)=false vize_patina library",
  rustc: "",
  cpu: "",
};
const head = join(root, "head");
const paths: string[] = [];
for (const path of trackedFiles(head)) {
  const absolute = join(head, path);
  if (!(path.endsWith(".html") || path.endsWith(".html.txt")) || !existsSync(absolute) || !statSync(absolute).isFile()) continue;
  const data = readFileSync(absolute);
  const decoded = utf8Input(data, path);
  if ("decodeError" in decoded) {
    receipt.nonStringInputs.push({ path, sha256: sha256(data), kind: "outside-&str-input-domain", decodeError: decoded.decodeError });
  } else {
    paths.push(path);
  }
}
assert(paths.length > 0);
const inputManifest = join(out, "manifest.json");
writeJson(inputManifest, paths.map((path) => join(head, path)));
const slotSource = standaloneSlotSource();
const slotFile = join(out, "slot-heavy.html");
writeFileSync(slotFile, slotSource);
const slotManifest = join(out, "slot-manifest.json");
writeJson(slotManifest, [slotFile]);
receipt.syntheticInputs = [{ path: "slot-heavy.html", sha256: sha256(slotSource), kind: "slot-classification-and-frozen-syntax" }];
const external = join(out, "external-manifest.txt");
writeFileSync(external, paths.map((path) => join(head, path) + "\0").join(""));
receipt.inputs = paths.map((path) => ({ path, sha256: sha256(readFileSync(join(head, path))) }));
const observer = join(root, "tools/benchmarks/scripts/standalone-html-profile.rs");
receipt.observerSha256 = sha256(readFileSync(observer));
const publicObserver = readText(observer)
  .replaceAll("use super::Linter;", "use vize_patina::Linter;")
  .replaceAll("crate::preset::LintPreset", "vize_patina::LintPreset")
  .replaceAll('#[test]\n#[ignore = "complete original HTML public-entry packets and paired timings"]\nfn standalone_html_profile()', "fn main()");
assert(publicObserver.includes("fn main()") && !publicObserver.includes("#[test]"));
receipt.publicObserverSha256 = sha256(publicObserver);
receipt.rustc = checked(["rustc", "-Vv"]);
receipt.cpu = checked(["lscpu"]);
const source = join(root, "measurement-source");
checked(["git", "clone", "--no-hardlinks", head, source]);
const target = join(requiredEnv("RUNNER_TEMP"), "standalone-html-target");
const controls: readonly [string, string[]][] = [
  ["focused", ["linter::engine::standalone::tests::", "--nocapture"]],
  ["text-reads", ["markup::node::tests::", "--nocapture"]],
  ["surface-queries", ["markup::l2::surface_index::tests::", "--nocapture"]],
  ["callback-metadata", ["markup::batch::tests::", "--nocapture"]],
  ["parse-diagnostics", ["linter::engine::parse_diagnostics::tests::", "--nocapture"]],
  ["facade-battery", ["linter::engine::sfc::facade::tests::", "--nocapture"]],
  ["external", ["linter::engine::standalone::tests::standalone_html_external_corpus_preserves_complete_packets", "--exact", "--ignored", "--nocapture"]],
];
for (const role of ["base", "head"] as const) {
  let revision = checked(["git", "rev-parse", "HEAD"], { cwd: join(root, role) }).trim();
  checkoutClean(source, revision);
  revision = checked(["git", "rev-parse", "HEAD"], { cwd: source }).trim();
  const product = join(source, "crates/vize_patina/src/linter/engine/standalone.rs");
  const tests = join(dirname(product), "standalone/tests.rs");
  if (role === "base") {
    if (!existsSync(dirname(tests))) mkdirSync(dirname(tests));
    writeFileSync(tests, readFileSync(join(head, "crates/vize_patina/src/linter/engine/standalone/tests.rs")));
    writeFileSync(product, readText(product) + "\n#[cfg(test)]\nmod tests;\n");
  }
  writeFileSync(product, readText(product) + "\n#[cfg(test)]\nmod profile;\n");
  writeFileSync(join(dirname(product), "standalone/profile.rs"), readFileSync(observer));
  writeFileSync(join(out, `${role}-test-module.patch`), checked(["git", "diff", "--", relative(source, product)], { cwd: source }));
  let argv = ["cargo", "test", "--locked", "--profile", "ci-opt", "-p", "vize_patina", "--lib", "--no-run", "--message-format=json-render-diagnostics"];
  let child = run(argv, { cwd: source, env: { ...process.env, CARGO_TARGET_DIR: target } });
  writeFileSync(join(out, `${role}-build.stderr.txt`), child.stderr);
  writeFileSync(join(out, `${role}-build.stdout.jsonl`), child.stdout);
  assert.equal(child.status, 0, child.stderr.slice(-8000));
  let artifact = executableArtifact(cargoArtifacts(child.stdout), "vize_patina");
  const binary = join(requiredEnv("RUNNER_TEMP"), `${role}-profile-binary`);
  copyExecutable(artifact.executable, binary);
  const unit: BuildReceipt = { revision, binary, sha256: sha256(readFileSync(binary)), argv, features: artifact.features, profile: artifact.profile };
  roles[role] = unit;
  for (const [label, args] of controls) {
    child = run([binary, ...args], { cwd: source, env: { ...process.env, VIZE_STANDALONE_HTML_MANIFEST: external } });
    writeFileSync(join(out, `${role}-${label}.stdout.txt`), child.stdout);
    writeFileSync(join(out, `${role}-${label}.stderr.txt`), child.stderr);
    assert.equal(child.status, 0, child.stdout.slice(-8000) + child.stderr.slice(-8000));
    if (label !== "text-reads" || role === "head") {
      assert(/test result: ok\. [1-9][0-9]* passed/.test(child.stdout), JSON.stringify([role, label, "empty focused control", child.stdout]));
    }
  }
  const entityArgv = ["cargo", "test", "--locked", "--profile", "ci-opt", "-p", "vize_l4", "--lib", "targets::dom::artifact::entity::tests::", "--", "--nocapture"];
  child = run(entityArgv, { cwd: source, env: { ...process.env, CARGO_TARGET_DIR: target } });
  writeFileSync(join(out, `${role}-l4-entities.stdout.txt`), child.stdout);
  writeFileSync(join(out, `${role}-l4-entities.stderr.txt`), child.stderr);
  assert.equal(child.status, 0, child.stdout.slice(-8000) + child.stderr.slice(-8000));
  assert(/test result: ok\. [1-9][0-9]* passed/.test(child.stdout), JSON.stringify([role, "empty L4 entity control", child.stdout]));
  const unitControls = { ...unit };
  const manifest = join(source, "crates/vize_patina/Cargo.toml");
  writeFileSync(manifest, readText(manifest) + '\n[[bench]]\nname = "html_public_entry_profile"\nharness = false\n');
  writeFileSync(join(source, "crates/vize_patina/benches/html_public_entry_profile.rs"), publicObserver);
  writeFileSync(join(out, `${role}-public-observer.rs`), publicObserver);
  writeFileSync(join(out, `${role}-observer-recipe.patch`), checked(["git", "diff", "--", "crates/vize_patina/Cargo.toml", "crates/vize_patina/src/linter/engine/standalone.rs"], { cwd: source }));
  argv = ["cargo", "bench", "--locked", "--profile", "ci-opt", "-p", "vize_patina", "--bench", "html_public_entry_profile", "--no-run", "--message-format=json-render-diagnostics"];
  child = run(argv, { cwd: source, env: { ...process.env, CARGO_TARGET_DIR: target } });
  writeFileSync(join(out, `${role}-public-build.stderr.txt`), child.stderr);
  writeFileSync(join(out, `${role}-public-build.stdout.jsonl`), child.stdout);
  assert.equal(child.status, 0, child.stderr.slice(-8000));
  const artifacts = cargoArtifacts(child.stdout);
  artifact = executableArtifact(artifacts, "html_public_entry_profile");
  const normalLibraries = artifacts.filter((item) => item.target.name === "vize_patina" && item.target.kind.includes("lib") && !item.profile.test);
  const normalLibrary = normalLibraries.at(-1);
  assert(normalLibrary, "public observer must link a normal, non-test library artifact");
  const retained = join(requiredEnv("RUNNER_TEMP"), `${role}-public-profile-binary`);
  copyExecutable(artifact.executable, retained);
  roles[role] = {
    revision, binary: retained, sha256: sha256(readFileSync(retained)), argv,
    features: artifact.features, profile: artifact.profile, unitControls,
    normalLibraryProfile: normalLibrary.profile, normalLibraryFeatures: normalLibrary.features,
  };
  rmSync(target, { recursive: true });
}

const summary: GroupSummary[] = [];
for (const group of ["all", "small", "slots"]) {
  for (const preset of ["default", "opinionated", "essential", "incremental", "ecosystem", "nuxt", "all"]) {
    const samples: Record<Role, HtmlMeasurement[]> = { base: [], head: [] };
    for (let pair = 0; pair < 5; pair++) {
      const order: Role[] = pair % 2 === 0 ? ["base", "head"] : ["head", "base"];
      for (const role of order) {
        const packet = join(out, `${group}-${preset}-${role}-${pair}.json`);
        const memory = packet.replace(/\.json$/, ".rss.txt");
        const build = roles[role];
        assert(build);
        const argv = ["/usr/bin/time", "-f", "%M", "-o", memory, build.binary];
        const child = run(argv, { cwd: source, env: {
          ...process.env, VIZE_HTML_MANIFEST: group === "slots" ? slotManifest : inputManifest,
          VIZE_HTML_OUTPUT: packet, VIZE_HTML_PRESET: preset, VIZE_HTML_GROUP: group,
        } });
        writeFileSync(join(out, `${group}-${preset}-${role}-${pair}.stderr.txt`), child.stderr);
        assert.equal(child.status, 0, child.stdout.slice(-8000) + child.stderr.slice(-8000));
        samples[role].push(htmlMeasurement(packet));
        const maxRssKiB = Number(readText(memory).trim());
        assert(Number.isInteger(maxRssKiB), "invalid maximum RSS receipt");
        receipt.processes.push({ role, group, preset, pair, maxRssKiB });
      }
    }
    assert.equal(samples.base.length, 5);
    assert.equal(samples.head.length, 5);
    for (let index = 0; index < 5; index++) {
      assert.deepEqual(samples.base[index]?.packets, samples.head[index]?.packets, "complete public-entry diagnostic packet drift");
    }
    const base = samples.base.map((result) => median(result.samplesNs) / result.iterations);
    const headTimes = samples.head.map((result) => median(result.samplesNs) / result.iterations);
    const first = samples.base[0];
    assert(first);
    const perFile: FileSummary[] = [];
    if (group === "all") {
      for (let file = 0; file < first.files; file++) {
        const processMedians = (measurements: HtmlMeasurement[]): number[] => measurements.map((result) => {
          const entry = result.perFile[file];
          assert(entry, "missing per-file measurement");
          return median(entry.samplesNs) / entry.iterations;
        });
        const baseFile = processMedians(samples.base);
        const headFile = processMedians(samples.head);
        const entry = first.perFile[file];
        assert(entry);
        perFile.push({ path: entry.path, baseProcessMediansNs: baseFile, headProcessMediansNs: headFile, pairedRatio: median(pairedRatios(baseFile, headFile)) });
      }
    }
    writeJson(join(out, `${group}-${preset}-per-file-summary.json`), perFile, true);
    summary.push({ group, preset, files: first.files, baseProcessMediansNs: base, headProcessMediansNs: headTimes, pairedRatio: median(pairedRatios(base, headTimes)) });
  }
}
writeJson(join(out, "summary.json"), summary, true);
writeJson(join(out, "receipt.json"), receipt, true);
console.log(JSON.stringify(summary, null, 2));
