import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertPackageOutput,
  digest,
  pinnedReleaseCandidate,
  providerSizeSummary,
  stageProvider,
  targets,
} from "./artifacts.ts";
import { assertPlatformVsix } from "./assert.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const [target, artifactInput, outputInput, ...extra] = process.argv.slice(2);
assert(
  target && artifactInput && outputInput && extra.length === 0,
  "Usage: node .x/support/editors/typescript-provider/package.ts <rustTarget> <artifactDir> <outVsix>",
);
assert(Object.hasOwn(targets, target), `Unknown Rust target: ${target}`);
const artifactDir = path.resolve(artifactInput),
  output = path.resolve(outputInput);
const extension = path.join(root, "language_tools/editors/vscode");
assertPackageOutput(root, output);
const staging = path.join(extension, "native/typescript-projection");
assert(
  !fs.existsSync(staging),
  "Native provider staging already exists; preserve it and resolve the prior operation first",
);
const lock = path.join(root, "language_tools/editors/.typescript-provider-package.lock");
const descriptor = fs.openSync(lock, "wx");
const run = (command: string, args: string[]) =>
  execFileSync(command, args, { cwd: extension, stdio: "inherit" });
try {
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const pinned = pinnedReleaseCandidate();
  const receipt = stageProvider(root, artifactDir, staging, head, target, pinned);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  run(process.execPath, [
    path.join(root, ".x/commands/editors/vscode/sync-typescript-plugin.ts"),
    "stage",
  ]);
  run(process.execPath, [
    path.join(root, ".x/commands/editors/vscode/run-package-bin.ts"),
    "@vscode/vsce",
    "vsce",
    "package",
    "--target",
    receipt.targetPlatform,
    "--no-dependencies",
    "--out",
    output,
  ]);
  run(process.execPath, [
    path.join(root, ".x/commands/editors/vscode/sync-typescript-plugin.ts"),
    "inject",
    output,
  ]);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    const image = receipt.files.find((file) => file.path === receipt.nodeFile);
    assert(image, "Missing native image size in the producer receipt");
    // Write before validation so the package size remains visible if it exceeds the budget.
    try {
      fs.appendFileSync(
        summary,
        providerSizeSummary(receipt.targetPlatform, image.bytes, fs.statSync(output).size),
      );
    } catch {
      console.warn("Could not write the platform VSIX size summary");
    }
  }
  assertPlatformVsix(root, output, receipt, pinned);
  fs.writeFileSync(
    `${output}.receipt.json`,
    `${JSON.stringify({ schema: "vize.platformVsix.v1", source: receipt.source, version: receipt.releaseVersion, target: receipt.targetPlatform, vsix: path.basename(output), bytes: fs.statSync(output).size, sha256: digest(fs.readFileSync(output)), provider: receipt }, null, 2)}\n`,
  );
} finally {
  fs.closeSync(descriptor);
  fs.unlinkSync(lock);
  fs.rmSync(staging, { recursive: true, force: true });
  try {
    fs.rmdirSync(path.dirname(staging));
  } catch {
    /* Preserve other native artifacts. */
  }
}
