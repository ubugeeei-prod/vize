/** Authenticated loader/type outputs from one successful normal N-API invocation. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { CommandEnvironment } from "../command-runtime.ts";
import { nativeReceiptImageFile } from "./native-build-receipt.ts";

export const generatedNapiFiles: Readonly<Record<string, readonly string[]>> = {
  "npm/native": ["index.d.ts", "index.js"],
  "npm/fresco-native": ["index.js"],
};

export interface SourceImage {
  readonly bytes: number;
  readonly sha256: string;
}
export interface GeneratedSourceReceipt {
  readonly format: "vize.generated-napi-source";
  readonly formatVersion: 1;
  readonly source: string;
  readonly releaseVersion: string;
  readonly rustTarget: string;
  readonly directory: string;
  readonly invocationToken: string;
  readonly image: SourceImage & { readonly file: string };
  readonly files: readonly {
    readonly file: string;
    readonly before: SourceImage;
    readonly after: SourceImage;
  }[];
}
interface Context {
  readonly output: string;
  readonly root: string;
  readonly source: string;
  readonly releaseVersion: string;
  readonly target: string;
  readonly directory: string;
  readonly invocationToken: string;
  readonly files: readonly { readonly file: string; readonly before: SourceImage }[];
}

export function sourceImage(bytes: Uint8Array): SourceImage {
  return { bytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex") };
}

/** Loader files must remain ordinary non-executable files, never links or devices. */
export function generatedFileImage(file: string): SourceImage {
  const stat = lstatSync(file);
  assert(stat.isFile() && !stat.isSymbolicLink() && (stat.mode & 0o111) === 0, file);
  return sourceImage(readFileSync(file));
}

function git(root: string, ...args: string[]): Buffer {
  return execFileSync("git", ["-C", root, ...args], { maxBuffer: 16 * 1024 * 1024 });
}

/** Opt-in callers require pristine canonical source before the actual producer runs. */
export function beginGeneratedNapiSource(
  packageDir: string,
  target: string,
  env: CommandEnvironment,
): Context | undefined {
  const output = env.VIZE_NATIVE_GENERATED_SOURCE_RECEIPT;
  if (!output) return undefined;
  rmSync(output, { force: true });
  const packageRoot = realpathSync(packageDir);
  const root = git(packageRoot, "rev-parse", "--show-toplevel").toString().trim();
  const directory = path.relative(root, packageRoot).split(path.sep).join("/");
  const selected = generatedNapiFiles[directory];
  assert(selected, "only canonical native package loaders may receive source receipts");
  const source = git(root, "rev-parse", "HEAD").toString().trim();
  assert.match(source, /^[a-f0-9]{40}$/);
  const manifest = JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8"));
  const releaseVersion = env.VIZE_RELEASE_VERSION;
  assert(releaseVersion && manifest.version === releaseVersion);
  const invocationToken = env.VIZE_NATIVE_BUILD_TOKEN;
  assert(invocationToken && /^[a-f0-9]{32}$/.test(invocationToken));
  const files = selected.map((file) => {
    const relative = `${directory}/${file}`;
    const before = generatedFileImage(path.join(root, relative));
    assert.deepEqual(before, sourceImage(git(root, "show", `${source}:${relative}`)), relative);
    return { file: relative, before };
  });
  return { output, root, source, releaseVersion, target, directory, invocationToken, files };
}

/**
 * Called only after the normal producer succeeds. The SDK compiler separately
 * proves its embedded token; the Fresco receipt claims generated-file custody,
 * not an embedded token or SDK-compiler role for the Fresco image.
 */
export function finishGeneratedNapiSource(context: Context | undefined, crateName: string): void {
  if (!context) return;
  const { root, source, directory, invocationToken, files } = context;
  assert.equal(git(root, "rev-parse", "HEAD").toString().trim(), source);
  const file = `${directory}/${nativeReceiptImageFile(crateName, context.target)}`;
  const nativeFile = path.join(root, file);
  const stat = lstatSync(nativeFile);
  assert(stat.isFile() && !stat.isSymbolicLink(), "ordinary producer image required");
  const bytes = readFileSync(nativeFile);
  if (directory === "npm/native") assert(bytes.includes(Buffer.from(invocationToken)));
  const receipt: GeneratedSourceReceipt = {
    format: "vize.generated-napi-source",
    formatVersion: 1,
    source,
    releaseVersion: context.releaseVersion,
    rustTarget: context.target,
    directory,
    invocationToken,
    image: { file, ...sourceImage(bytes) },
    files: files.map(({ file, before }) => ({
      file,
      before,
      after: generatedFileImage(path.join(root, file)),
    })),
  };
  mkdirSync(path.dirname(context.output), { recursive: true });
  writeFileSync(context.output, JSON.stringify(receipt, null, 2) + "\n");
}
