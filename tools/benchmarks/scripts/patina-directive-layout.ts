/** Inspect exact default plans and return ABI; no timing acceptance here. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  cargoArtifacts, checked, checkoutClean, copyExecutable, executableArtifact,
  object, parseJson, readText, requiredEnv, run, sha256, writeJson,
} from "./patina-profile-support.ts";
import type { JsonObject } from "./patina-profile-support.ts";

interface BenchReceipt { argv: string[]; sha256: string; profile: JsonObject; features: string[] }
interface RoleReceipt { revision: string; plans: JsonObject[]; planArgv: string[]; bench?: BenchReceipt }

const root = requiredEnv("GITHUB_WORKSPACE");
const out = join(root, "patina-directive-layout");
mkdirSync(out);
const source = join(root, "measurement-source");
checked(["git", "clone", "--no-hardlinks", join(root, "inline10"), source]);
const target = join(requiredEnv("RUNNER_TEMP"), "directive-layout-target");
const observer = readText(join(root, "tools/benchmarks/scripts/patina-directive-layout.rs"));
const receipt = {
  driver: requiredEnv("GITHUB_SHA"),
  rustc: checked(["rustc", "-Vv"]),
  roles: {} as Partial<Record<"base" | "inline10" | "inline16", RoleReceipt>>,
};
for (const role of ["base", "inline10", "inline16"] as const) {
  const revision = checked(["git", "rev-parse", "HEAD"], { cwd: join(root, role) }).trim();
  checkoutClean(source, revision);
  const product = join(source, "crates/vize_patina/src/markup/batch.rs");
  writeFileSync(product, readText(product) + "\n" + observer);
  writeFileSync(join(out, `${role}-test-probe.patch`), checked(["git", "diff"], { cwd: source }));
  let argv = ["cargo", "test", "--locked", "--profile", "ci-opt", "-p", "vize_patina", "--lib", "markup::batch::directive_layout_probe::record_default_plans", "--", "--exact", "--nocapture"];
  console.log("Plan observer", role, revision);
  let child = run(argv, { cwd: source, env: { ...process.env, CARGO_TARGET_DIR: target } });
  writeFileSync(join(out, `${role}-plan.stdout.txt`), child.stdout);
  writeFileSync(join(out, `${role}-plan.stderr.txt`), child.stderr);
  assert.equal(child.status, 0, child.stdout.slice(-8000) + child.stderr.slice(-8000));
  assert(/test result: ok\. 1 passed;/.test(child.stdout), child.stdout.slice(-8000));
  const plans = child.stdout.split(/\r?\n/).filter((line) => line.startsWith("PLAN ")).map((line) => object(parseJson(line.slice("PLAN ".length))));
  assert.equal(plans.length, 2, child.stdout.slice(-8000));
  const roleReceipt: RoleReceipt = { revision, plans, planArgv: argv };
  receipt.roles[role] = roleReceipt;
  console.log(JSON.stringify({ role, plans }, null, 2));
  writeJson(join(out, "receipt.json"), receipt, true);
  argv = ["cargo", "bench", "--locked", "-p", "vize_patina", "--bench", "davinci_markup", "--no-run", "--message-format=json-render-diagnostics"];
  child = run(argv, { cwd: source, env: { ...process.env, CARGO_TARGET_DIR: target } });
  writeFileSync(join(out, `${role}-build.stdout.jsonl`), child.stdout);
  writeFileSync(join(out, `${role}-build.stderr.txt`), child.stderr);
  assert.equal(child.status, 0, child.stderr.slice(-8000));
  const artifact = executableArtifact(cargoArtifacts(child.stdout), "davinci_markup");
  const binary = join(out, `${role}-original-bench`);
  copyExecutable(artifact.executable, binary);
  const assembly = checked(["objdump", "-Cd", "--no-show-raw-insn", binary]);
  const functions = assembly.split(/(?=^[0-9a-f]+ <[^\n]+>:$)/m);
  const names = ["vize_patina::markup::batch::MarkupRules::new", "<vize_patina::markup::batch::MarkupRules>::new", "davinci_markup::davinci_markup", "davinci_markup::davinci_l2_markup"];
  const selectedFunctions = functions.filter((body) => names.some((name) => body.includes(name)));
  assert(selectedFunctions.length > 0, "no constructor/caller disassembly found");
  writeFileSync(join(out, `${role}-constructor-and-callers.asm`), selectedFunctions.join("\n"));
  roleReceipt.bench = { argv, sha256: sha256(readFileSync(binary)), profile: artifact.profile, features: artifact.features };
  writeJson(join(out, "receipt.json"), receipt, true);
}
