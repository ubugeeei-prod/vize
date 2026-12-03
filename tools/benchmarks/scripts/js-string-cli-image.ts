/** Bound the reviewed A1/A2/B producer; no product or timing invocation. */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { captureProcessOutputs, retainedCommand } from "./patina-command.ts";
import type { CommandEvidence } from "./patina-command.ts";
import { requiredEnv, sha256, writeJson } from "./patina-profile-support.ts";

const BASE = "5f4b7aa078c90d67894e89230e1e76d32e932817";
const HEAD = "f67b3c27619fce3473668aca5c12b2b711b23acf";
const EPOCH = "1796331678";
const KERNEL = "d7b19bf579acf2c61299be89559beca653a19b24";

function main(): void {
  const root = resolve(requiredEnv("GITHUB_WORKSPACE"));
  const out = join(root, "performance-observation"); mkdirSync(out, { recursive: true });
  const phase = process.argv.includes("--preflight-only") ? "preflight" : "image";
  const started = Number(requiredEnv("VIZE_QUALIFICATION_STARTED_SECONDS"));
  assert(Number.isSafeInteger(started) && started > 0 && started * 1000 <= Date.now());
  const deadlineAtMs = started * 1000 + 31 * 60 * 1000;
  const scripts = fileURLToPath(new URL("./", import.meta.url));
  const commands: CommandEvidence[] = [];
  const receipt: Record<string, unknown> = { phase, driver: requiredEnv("GITHUB_SHA"), source: HEAD, base: BASE, inheritedKernel: KERNEL, epoch: EPOCH, outcome: "started", commands, newTimingDraws: 0, nativeProductInvocations: 0, builds: 3, scope: "Prospective normal ci-opt CLI A1=A2=B whole-image control at common source and target paths; original47204917065 HOLD retained; no release, wall, RSS or native acceptance", budget: { started, deadlineAtMs, workMinutes: 31, jobMinutes: 40, reserveMinutes: 9 } };
  const save = (): void => writeJson(join(out, `${phase}-controller.json`), receipt, true);
  const env = { ...process.env, BASE_SHA: BASE, HEAD_SHA: HEAD, CARGO_BUILD_JOBS: "2", CARGO_INCREMENTAL: "0" };
  const checked = (label: string, argv: string[]): string => {
    const result = retainedCommand(out, `${phase}-${label}`, argv, { cwd: root, env, deadlineAtMs }, (row) => { commands.push(row); save(); }, label === "build" ? () => {
      const target = join(requiredEnv("RUNNER_TEMP"), "pr-performance-controlled-target");
      const missing = ["base", "control", "head"].filter((role) => !existsSync(join(out, "build", role + ".json.binary/vize")));
      // Even a killed producer may have emitted an ELF before its own copy step.
      receipt.pendingImages = captureProcessOutputs(out, "pending-build-images", [
        { source: join(target, "ci-opt/vize"), name: "live-target-vize" },
        ...missing.map((role) => ({ source: join(target + "-retained-" + role, "ci-opt/vize"), name: role + "-vize" })),
      ]);
      save();
    } : undefined);
    assert.equal(result.status, 0, `${label}: ${result.stderr.slice(-6000)}`);
    return result.stdout;
  };
  try {
    assert.equal(process.version, "v24.14.0");
    for (const key of ["RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER", "CARGO_BUILD_TARGET", "CARGO_BUILD_BUILD_DIR"])
      assert.equal(process.env[key] ?? "", "", key);
    assert.deepEqual(Object.keys(process.env).filter((key) => key.startsWith("CARGO_PROFILE_")), []);
    receipt.files = ["js-string-cli-image.ts", "js-string-correctness.ts", "js-string-contracts.json", "pr-performance-build.ts", "pr-performance-controlled-builds.ts", "pr-performance-controlled-closure.ts", "pr-performance-image-elf.ts", "pr-performance-observation.ts"].map((name) => ({ name, sha256: sha256(readFileSync(join(scripts, name))) }));
    if (phase === "preflight") checked("source-proof", [process.execPath, join(scripts, "js-string-correctness.ts"), "--preflight-only"]);
    const proof: unknown = JSON.parse(readFileSync(join(root, "js-string-correctness/preflight-receipt.json"), "utf8"));
    assert(proof !== null && typeof proof === "object" && !Array.isArray(proof));
    const sourceProof = proof as Record<string, unknown>;
    assert.equal(sourceProof.outcome, "passed"); assert.equal(sourceProof.driver, receipt.driver);
    assert.equal(sourceProof.source, HEAD); assert.equal(sourceProof.base, BASE);
    receipt.sourceProofSha256 = sha256(readFileSync(join(root, "js-string-correctness/preflight-receipt.json")));
    assert.equal(checked("source-head", ["git", "-C", join(root, "head"), "rev-parse", "HEAD"]).trim(), HEAD);
    assert.equal(checked("source-clean", ["git", "-C", join(root, "head"), "status", "--porcelain=v1", "--untracked-files=all"]), "");
    assert.equal(checked("base-epoch", ["git", "-C", join(root, "head"), "show", "-s", "--format=%ct", BASE]).trim(), EPOCH);
    if (phase === "preflight") { receipt.outcome = "passed-preflight"; return; }
    assert.equal(process.platform, "linux"); assert.equal(process.arch, "x64");
    checked("build", [process.execPath, join(scripts, "pr-performance-controlled-builds.ts"), "build"]);
    checked("validate", [process.execPath, join(scripts, "pr-performance-controlled-builds.ts"), "validate"]);
    const result = retainedCommand(out, "image-closure", [process.execPath, join(scripts, "pr-performance-observation.ts"), "--base-source", BASE, "--head-source", HEAD, "--out", join(out, "controlled-report")], { cwd: root, env: { ...env, VIZE_PR_IMAGE_CONTROL_ONLY: "1" }, deadlineAtMs }, (row) => { commands.push(row); save(); });
    assert.equal(result.status, 0, result.stderr.slice(-6000));
    receipt.outcome = "all-three-whole-images-identical";
  } catch (error: unknown) {
    receipt.outcome = "failed-hold"; receipt.failure = error instanceof Error ? { message: error.message, stack: error.stack ?? null } : String(error); throw error;
  } finally { save(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
