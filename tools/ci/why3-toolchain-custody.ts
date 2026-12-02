import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { captureMetadata } from "./commands/creusot-metadata-capture.ts";

export const SOURCE = "e4c5543c9d3cf4f10a44a5119c5b1e96a9d498cf";
export const ROOT_DRV = "/nix/store/xihrr3vf0np1fnfvnk4h5r7w5a4m8w6k-creusot-wrapped.drv";
export const ROOT_OUT = "/nix/store/jpjvdwmixgx4zcqfc4sdjql5f6v7fqzv-creusot-wrapped";
const ARCHIVE_SHA = "6927674eaa81ee6a477f51ae921c5a4db6f28436e05dcb8011ebe3d418d940e5";
const INVENTORY_SHA = "19cbee0fc66de7afc86bb8055c2e981af1844e26e2c76782467e9fee4c621d6c";
const HEX40 = /^[a-f0-9]{40}$/;
const HEX64 = /^[a-f0-9]{64}$/;
const STORE_PATH = /^\/nix\/store\/[0123456789abcdfghijklmnpqrsvwxyz]{32}-[A-Za-z0-9+._?=-]+$/;
const NAR_HASH = /^sha256:[0123456789abcdfghijklmnpqrsvwxyz]{52}$/;

export interface Context {
  source: string;
  sourceTree: string;
  driver: string;
  runId: string;
  runAttempt: string;
}
export interface ClosureRecord {
  path: string;
  narHash: string;
}
export interface Manifest {
  schema: "vize.creusot.toolchain-prerequisite";
  version: 3;
  role: "build-only";
  proofReplayed: false;
  context: Context;
  rootDerivation: string;
  toolchainRoot: string;
  sourceReceiptSha256: string;
  closureSha256: string;
  closure: ClosureRecord[];
  proofShell: ProofShell;
}
export type Command = (args: readonly string[], options?: { cwd: string }) => string;
let captureDirectory: string | undefined;
const command: Command = (args, options) => {
  if (!captureDirectory) {
    const temp = text(process.env.RUNNER_TEMP, /^\/.+/);
    assert(realpathSync(temp) === temp);
    const operation = text(process.env.TOOLCHAIN_OPERATION, /^(plan-shell|create|verify)$/);
    const root = join(
      temp,
      operation === "verify" ? "creusot-toolchain-prerequisite" : "why3-source-proof",
    );
    mkdirSync(root, { recursive: true });
    assert(realpathSync(root) === root);
    captureDirectory = mkdtempSync(join(root, `metadata-${operation}-`));
  }
  return captureMetadata(args, captureDirectory, options?.cwd).toString("utf8").trim();
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
function object(value: unknown, keys?: readonly string[]): Record<string, unknown> {
  assert(isRecord(value), "expected an object");
  if (keys)
    assert.deepEqual(
      Object.keys(value).sort(compareText),
      [...keys].sort(compareText),
      "unexpected object fields",
    );
  return value;
}
function text(value: unknown, pattern: RegExp): string {
  assert(typeof value === "string" && pattern.test(value), "malformed string field");
  return value;
}
export function digest(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}
export function closureDigest(value: ClosureRecord[]): string {
  return digest(JSON.stringify(value.map(({ path, narHash }) => ({ narHash, path }))));
}
export function parseContext(value: unknown): Context {
  const row = object(value, ["source", "sourceTree", "driver", "runId", "runAttempt"]);
  assert.equal(row.source, SOURCE);
  return {
    source: SOURCE,
    sourceTree: text(row.sourceTree, HEX40),
    driver: text(row.driver, HEX40),
    runId: text(row.runId, /^[1-9][0-9]*$/),
    runAttempt: text(row.runAttempt, /^[1-9][0-9]*$/),
  };
}
export function parseClosure(value: unknown): ClosureRecord[] {
  assert(Array.isArray(value) && value.length > 10, "complete runtime closure required");
  const rows = value.map((item: unknown) => {
    const row = object(item, ["path", "narHash"]);
    return { path: text(row.path, STORE_PATH), narHash: text(row.narHash, NAR_HASH) };
  });
  const paths = rows.map((row) => row.path);
  assert.deepEqual(
    paths,
    [...new Set(paths)].sort(compareText),
    "closure must be sorted and unique",
  );
  assert(paths.includes(ROOT_OUT), "actual toolchain output missing");
  return rows;
}
export function validateSourceReceipt(value: unknown, context: Context): void {
  const row = object(value);
  assert.equal(row.source, SOURCE);
  assert.equal(row.driver, context.driver);
  assert.equal(row.candidateRootDrv, ROOT_DRV);
  assert.equal(row.flatArchiveSha256, ARCHIVE_SHA);
  assert.equal(row.relativeInventorySha256, INVENTORY_SHA);
  assert.equal(row.relativeMemberCount, 5382);
  assert.equal(row.freeWrapperPathsPreserved, true);
  assert.equal(row.allOtherPinsPreserved, true);
  assert.equal(row.unchangedDerivationCount, 2711);
}
export interface ProofShell {
  drvPath: string;
  nativeBuildInputs: { drvPath: string; outputPath: string }[];
}
export function parseProofShell(value: unknown): ProofShell {
  const row = object(value, ["drvPath", "nativeBuildInputs"]);
  const drvPath = text(row.drvPath, STORE_PATH);
  assert(drvPath.endsWith("-nix-shell.drv"));
  assert(
    Array.isArray(row.nativeBuildInputs) && row.nativeBuildInputs.length === 1,
    "the actual proof shell must contain exactly the reviewed free toolchain",
  );
  const input = object(row.nativeBuildInputs[0], ["drvPath", "outputPath"]);
  assert.equal(input.drvPath, ROOT_DRV);
  assert.equal(input.outputPath, ROOT_OUT);
  return { drvPath, nativeBuildInputs: [{ drvPath: ROOT_DRV, outputPath: ROOT_OUT }] };
}
export const PROOF_SHELL_PROJECTION =
  "shell: { drvPath = shell.drvPath; nativeBuildInputs = map (dep: { drvPath = dep.drvPath; outputPath = dep.outPath; }) shell.nativeBuildInputs; }";
export function evaluateProofShell(run: Command = command): ProofShell {
  const raw: unknown = JSON.parse(
    run([
      "nix",
      "eval",
      "--json",
      "--apply",
      PROOF_SHELL_PROJECTION,
      "path:./tools/nix/creusot#devShells.x86_64-linux.default",
    ]),
  );
  return parseProofShell(raw);
}
export function verifyShellSerializer(run: Command = command): void {
  const shell = `{ drvPath = "/nix/store/${"2".repeat(32)}-nix-shell.drv"; nativeBuildInputs = [ { drvPath = "${ROOT_DRV}"; outPath = "${ROOT_OUT}"; } ]; }`;
  const evaluate = (projection: string): unknown =>
    JSON.parse(run(["nix", "eval", "--json", "--expr", `(${projection}) (${shell})`]));
  assert.deepEqual(parseProofShell(evaluate(PROOF_SHELL_PROJECTION)), {
    drvPath: `/nix/store/${"2".repeat(32)}-nix-shell.drv`,
    nativeBuildInputs: [{ drvPath: ROOT_DRV, outputPath: ROOT_OUT }],
  });
  const incompatible = evaluate(PROOF_SHELL_PROJECTION.replace("outputPath =", "outPath ="));
  assert.throws(() => parseProofShell(incompatible));
}
export function validateProofShell(run: Command = command): void {
  run(["nix", "develop", "path:../../../tools/nix/creusot", "--command", "true"], {
    cwd: resolve("tests/formal/creusot"),
  });
}
export function parseManifest(
  value: unknown,
  context: Context,
  receiptSha: string,
  actual?: ClosureRecord[],
): Manifest {
  const row = object(value, [
    "schema",
    "version",
    "role",
    "proofReplayed",
    "context",
    "rootDerivation",
    "toolchainRoot",
    "sourceReceiptSha256",
    "closureSha256",
    "closure",
    "proofShell",
  ]);
  assert.equal(row.schema, "vize.creusot.toolchain-prerequisite");
  assert.equal(row.version, 3);
  assert.equal(row.role, "build-only");
  assert.equal(row.proofReplayed, false);
  const parsedContext = parseContext(row.context);
  assert.deepEqual(parsedContext, context, "foreign source/run/attempt context");
  assert.equal(row.rootDerivation, ROOT_DRV);
  assert.equal(row.toolchainRoot, ROOT_OUT);
  assert.equal(text(row.sourceReceiptSha256, HEX64), receiptSha);
  const closure = parseClosure(row.closure);
  const proofShell = parseProofShell(row.proofShell);
  const closureSha256 = text(row.closureSha256, HEX64);
  assert.equal(closureSha256, closureDigest(closure));
  if (actual)
    assert.deepEqual(closure, parseClosure(actual), "restored closure differs from prerequisite");
  return {
    schema: "vize.creusot.toolchain-prerequisite",
    version: 3,
    role: "build-only",
    proofReplayed: false,
    context: parsedContext,
    rootDerivation: ROOT_DRV,
    toolchainRoot: ROOT_OUT,
    sourceReceiptSha256: receiptSha,
    closureSha256,
    closure,
    proofShell,
  };
}
export function storeClosure(run: Command = command): ClosureRecord[] {
  const paths = [
    ...new Set(run(["nix-store", "--query", "--requisites", ROOT_OUT]).split("\n")),
  ].sort(compareText);
  const rows = paths.map((path) => {
    text(path, STORE_PATH);
    const registered = text(run(["nix-store", "--query", "--hash", path]), NAR_HASH);
    const physical = text(
      `sha256:${run(["nix-hash", "--type", "sha256", "--base32", path])}`,
      NAR_HASH,
    );
    assert.equal(
      physical,
      registered,
      `physical runtime NAR differs from registered content: ${path}`,
    );
    return { path, narHash: physical };
  });
  return parseClosure(rows);
}
function readJson(path: string): { body: Buffer; value: unknown } {
  assert(!lstatSync(path).isSymbolicLink(), "artifact file must not be a symlink");
  const body = readFileSync(path);
  const value: unknown = JSON.parse(body.toString("utf8"));
  return { body, value };
}
export function main(env: NodeJS.ProcessEnv = process.env, run: Command = command): void {
  const operation = env.TOOLCHAIN_OPERATION;
  assert(operation === "create" || operation === "verify" || operation === "plan-shell");
  assert.equal(run(["git", "rev-parse", "HEAD"]), SOURCE);
  assert.equal(run(["git", "status", "--porcelain", "--untracked-files=no"]), "");
  const context = parseContext({
    source: SOURCE,
    sourceTree: run(["git", "rev-parse", "HEAD^{tree}"]),
    driver: env.GITHUB_SHA,
    runId: env.GITHUB_RUN_ID,
    runAttempt: env.GITHUB_RUN_ATTEMPT,
  });
  const temp = text(env.RUNNER_TEMP, /^\/.+/);
  const directory = join(
    temp,
    operation === "create" || operation === "plan-shell"
      ? "why3-source-proof"
      : "creusot-toolchain-prerequisite",
  );
  assert(
    isAbsolute(directory) && realpathSync(directory) === directory,
    "artifact path must be canonical",
  );
  const receipt = readJson(join(directory, "receipt.json"));
  validateSourceReceipt(receipt.value, context);
  const receiptSha = digest(receipt.body);
  if (operation === "plan-shell") {
    verifyShellSerializer(run);
    const proofShell = evaluateProofShell(run);
    console.log(JSON.stringify({ operation, source: SOURCE, proofShell, proofReplayed: false }));
    return;
  }
  const manifestPath = join(directory, "toolchain.json");
  let manifest: Manifest | undefined;
  if (operation === "verify") {
    const saved = readJson(manifestPath);
    assert.equal(
      digest(saved.body),
      text(env.EXPECTED_TOOLCHAIN_MANIFEST_SHA256, HEX64),
      "protected prerequisite manifest digest changed",
    );
    manifest = parseManifest(saved.value, context, receiptSha);
  }
  const proofShell = evaluateProofShell(run);
  const attr = "path:./tools/nix/creusot#packages.x86_64-linux.default";
  assert.equal(run(["nix", "eval", "--raw", `${attr}.drvPath`]), ROOT_DRV);
  assert.equal(run(["nix", "eval", "--raw", `${attr}.outPath`]), ROOT_OUT);
  if (operation === "create") assert.equal(realpathSync(join(temp, "creusot")), ROOT_OUT);
  // Hash physical NAR bytes, without repairing a mismatching cache in place.
  const actual = storeClosure(run);
  assert.equal(actual.length, 182, "the previously built runtime closure changed");
  assert.equal(
    closureDigest(actual),
    "0a68e20b70e968ccede1e0a428259da5ca6a5a83b947ed32fb334a26a63eb197",
  );
  if (operation === "create") {
    validateProofShell(run);
    manifest = parseManifest(
      {
        schema: "vize.creusot.toolchain-prerequisite",
        version: 3,
        role: "build-only",
        proofReplayed: false,
        context,
        rootDerivation: ROOT_DRV,
        toolchainRoot: ROOT_OUT,
        sourceReceiptSha256: receiptSha,
        closureSha256: closureDigest(actual),
        closure: actual,
        proofShell,
      },
      context,
      receiptSha,
      actual,
    );
    const body = `${JSON.stringify(manifest, null, 2)}\n`;
    writeFileSync(manifestPath, body, { flag: "wx" });
    appendFileSync(text(env.GITHUB_OUTPUT, /^\/.+/), `sha256=${digest(body)}\n`);
  } else {
    manifest = parseManifest(manifest, context, receiptSha, actual);
    assert.deepEqual(
      manifest.proofShell,
      proofShell,
      "restored proof shell differs from actual source",
    );
    validateProofShell(run);
  }
  console.log(
    JSON.stringify({
      operation,
      source: SOURCE,
      rootDerivation: ROOT_DRV,
      toolchainRoot: ROOT_OUT,
      closureSha256: manifest.closureSha256,
      paths: actual.length,
      proofReplayed: false,
    }),
  );
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
