/** Diagnostic instruction attribution; never used as a wall-time waiver. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  cargoArtifacts, checked, checkoutClean, copyExecutable, executableArtifact,
  htmlMeasurement, readText, requiredEnv, run, sha256, trackedFiles, utf8Input, writeJson,
} from "./patina-profile-support.ts";
import type { JsonObject } from "./patina-profile-support.ts";

interface InputReceipt { path: string; sha256: string }
interface RoleReceipt {
  revision: string;
  sha256: string;
  argv: string[];
  profile: JsonObject;
  features: string[];
  normalLibraryProfile: JsonObject;
  normalLibraryFeatures: string[];
  callgrindArgv?: string[];
  files?: number;
}
interface Receipt {
  driver: string;
  roles: Partial<Record<"base" | "head", RoleReceipt>>;
  inputs: InputReceipt[];
  nonStringInput?: InputReceipt;
  publicObserverSha256?: string;
  rustc?: string;
  valgrind?: string;
  cpu?: string;
}

const root = requiredEnv("GITHUB_WORKSPACE");
const head = join(root, "head");
const out = join(root, "standalone-html-instructions");
mkdirSync(out);
const receipt: Receipt = { driver: requiredEnv("GITHUB_SHA"), roles: {}, inputs: [] };
const paths: string[] = [];
for (const relative of trackedFiles(head)) {
  if (!(relative.endsWith(".html") || relative.endsWith(".html.txt"))) continue;
  const path = join(head, relative);
  if (!existsSync(path) || !statSync(path).isFile()) continue;
  const data = readFileSync(path);
  if ("decodeError" in utf8Input(data, relative)) {
    receipt.nonStringInput = { path: relative, sha256: sha256(data) };
    continue;
  }
  paths.push(path);
  receipt.inputs.push({ path: relative, sha256: sha256(data) });
}
assert.equal(paths.length, 143);
const inputManifest = join(out, "manifest.json");
writeJson(inputManifest, paths);
const observer = join(root, "tools/benchmarks/scripts/standalone-html-profile.rs");
const publicObserver = readText(observer)
  .replaceAll("use super::Linter;", "use vize_patina::Linter;")
  .replaceAll("crate::preset::LintPreset", "vize_patina::LintPreset")
  .replaceAll('#[test]\n#[ignore = "complete original HTML public-entry packets and paired timings"]\nfn standalone_html_profile()', "fn main()");
assert(publicObserver.includes("fn main()") && !publicObserver.includes("#[test]"));
receipt.publicObserverSha256 = sha256(publicObserver);
receipt.rustc = checked(["rustc", "-Vv"]);
receipt.valgrind = checked(["valgrind", "--version"]);
receipt.cpu = checked(["lscpu"]);
const source = join(root, "measurement-source");
checked(["git", "clone", "--no-hardlinks", head, source]);
const target = join(requiredEnv("RUNNER_TEMP"), "standalone-html-target");
for (const role of ["base", "head"] as const) {
  const revision = checked(["git", "rev-parse", "HEAD"], { cwd: join(root, role) }).trim();
  checkoutClean(source, revision);
  // Match the normal-library consumer recipe from the frozen wall-time run.
  // The independently qualified private controls remain cfg(test)-only.
  const product = join(source, "crates/vize_patina/src/linter/engine/standalone.rs");
  const tests = join(dirname(product), "standalone/tests.rs");
  if (role === "base") {
    if (!existsSync(dirname(tests))) mkdirSync(dirname(tests));
    writeFileSync(tests, readFileSync(join(head, "crates/vize_patina/src/linter/engine/standalone/tests.rs")));
    writeFileSync(product, readText(product) + "\n#[cfg(test)]\nmod tests;\n");
  }
  writeFileSync(product, readText(product) + "\n#[cfg(test)]\nmod profile;\n");
  writeFileSync(join(dirname(product), "standalone/profile.rs"), readFileSync(observer));
  const manifest = join(source, "crates/vize_patina/Cargo.toml");
  writeFileSync(manifest, readText(manifest) + '\n[[bench]]\nname = "html_public_entry_profile"\nharness = false\n');
  writeFileSync(join(source, "crates/vize_patina/benches/html_public_entry_profile.rs"), publicObserver);
  writeFileSync(join(out, `${role}-observer.rs`), publicObserver);
  writeFileSync(join(out, `${role}-recipe.patch`), checked(["git", "diff"], { cwd: source }));
  let argv = ["cargo", "bench", "--locked", "--profile", "ci-opt", "-p", "vize_patina", "--bench", "html_public_entry_profile", "--no-run", "--message-format=json-render-diagnostics"];
  console.log("Building", role, revision);
  let child = run(argv, { cwd: source, env: { ...process.env, CARGO_TARGET_DIR: target } });
  writeFileSync(join(out, `${role}-build.stderr.txt`), child.stderr);
  writeFileSync(join(out, `${role}-build.stdout.jsonl`), child.stdout);
  assert.equal(child.status, 0, child.stderr.slice(-8000));
  const artifacts = cargoArtifacts(child.stdout);
  const normal = artifacts.filter((item) => item.target.name === "vize_patina" && item.target.kind.includes("lib") && !item.profile.test);
  const artifact = executableArtifact(artifacts, "html_public_entry_profile");
  const normalLibrary = normal.at(-1);
  assert(normalLibrary);
  const retained = join(requiredEnv("RUNNER_TEMP"), `${role}-public-profile-binary`);
  copyExecutable(artifact.executable, retained);
  const roleReceipt: RoleReceipt = {
    revision, sha256: sha256(readFileSync(retained)), argv, profile: artifact.profile,
    features: artifact.features, normalLibraryProfile: normalLibrary.profile, normalLibraryFeatures: normalLibrary.features,
  };
  receipt.roles[role] = roleReceipt;
  rmSync(target, { recursive: true });
  const packet = join(out, `${role}-packet.json`);
  const counts = join(out, `${role}.callgrind`);
  argv = ["valgrind", "--tool=callgrind", "--cache-sim=no", "--branch-sim=no", `--callgrind-out-file=${counts}`, retained];
  child = run(argv, { cwd: source, env: { ...process.env, VIZE_HTML_MANIFEST: inputManifest, VIZE_HTML_OUTPUT: packet, VIZE_HTML_PRESET: "default", VIZE_HTML_GROUP: "small" } });
  writeFileSync(join(out, `${role}-callgrind.stdout.txt`), child.stdout);
  writeFileSync(join(out, `${role}-callgrind.stderr.txt`), child.stderr);
  assert.equal(child.status, 0, child.stderr.slice(-8000));
  for (const inclusive of [false, true]) {
    const annotated = checked(["callgrind_annotate", "--auto=no", "--threshold=99", `--inclusive=${inclusive ? "yes" : "no"}`, counts]);
    writeFileSync(join(out, `${role}${inclusive ? "-inclusive" : "-self"}.txt`), annotated);
  }
  roleReceipt.callgrindArgv = argv;
  roleReceipt.files = htmlMeasurement(packet).files;
}
const base = htmlMeasurement(join(out, "base-packet.json"));
const headPacket = htmlMeasurement(join(out, "head-packet.json"));
assert.deepEqual(base.packets, headPacket.packets, "diagnostic packet drift under profiler");
assert.equal(base.files, headPacket.files);
assert.equal(base.files, 142);
writeJson(join(out, "receipt.json"), receipt, true);
console.log("Exact public packets retained for", base.files, "small files; instruction attribution is diagnostic only.");
