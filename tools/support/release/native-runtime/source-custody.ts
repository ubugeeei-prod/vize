/** Admit only source-bound loader outputs produced before the installed SDK build. */
import assert from "node:assert/strict";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import {
  generatedFileImage,
  generatedNapiFiles,
  sourceImage,
  type GeneratedSourceReceipt,
} from "../../github/generated-napi-source.ts";
import { nativeReceiptImageFile } from "../../github/native-build-receipt.ts";
import { git } from "./authority.ts";
import type { CompilerReceipt } from "./custody.ts";

const directories = ["npm/native", "npm/fresco-native"] as const;

function ordinaryDirectory(parent: string, name: string): string {
  const directory = path.join(parent, name);
  const stat = lstatSync(directory);
  assert(
    stat.isDirectory() && !stat.isSymbolicLink(),
    `ordinary source directory required: ${directory}`,
  );
  return directory;
}

function repositoryRoot(): string {
  return realpathSync(git(["rev-parse", "--show-toplevel"]).toString().trim());
}

/** The original producer packets remain in the SDK artifact for independent restoration. */
export function verifyGeneratedSourceReceipts(
  receipts: readonly GeneratedSourceReceipt[],
  compiler: CompilerReceipt,
  source: string,
  version: string,
): void {
  assert.equal(compiler.source, source);
  assert.equal(compiler.releaseVersion, version);
  assert.equal(compiler.rustTarget, "x86_64-unknown-linux-gnu");
  assert.deepEqual(
    receipts.map((receipt) => receipt.directory),
    directories,
  );
  for (const receipt of receipts) {
    assert.equal(receipt.format, "vize.generated-napi-source");
    assert.equal(receipt.formatVersion, 1);
    assert.equal(receipt.source, source);
    assert.equal(receipt.releaseVersion, version);
    assert.equal(receipt.rustTarget, compiler.rustTarget);
    assert.match(receipt.invocationToken, /^[a-f0-9]{32}$/);
    const selected = generatedNapiFiles[receipt.directory];
    assert(selected);
    assert.deepEqual(
      receipt.files.map((entry) => entry.file),
      selected.map((file) => `${receipt.directory}/${file}`),
    );
    for (const entry of receipt.files) {
      assert.deepEqual(entry.before, sourceImage(git(["show", `${source}:${entry.file}`])));
      assert(Number.isSafeInteger(entry.after.bytes) && entry.after.bytes >= 0);
      assert.match(entry.after.sha256, /^[a-f0-9]{64}$/);
    }
    const crate = receipt.directory === "npm/native" ? "vize_vitrine" : "vize_fresco";
    assert.equal(
      receipt.image.file,
      `${receipt.directory}/${nativeReceiptImageFile(crate, compiler.rustTarget)}`,
    );
    assert(Number.isSafeInteger(receipt.image.bytes) && receipt.image.bytes > 0);
    assert.match(receipt.image.sha256, /^[a-f0-9]{64}$/);
  }
  const [native, fresco] = receipts;
  assert(native && fresco);
  assert.equal(native.invocationToken, compiler.nativeBuildToken);
  assert.notEqual(fresco.invocationToken, native.invocationToken);
  assert.deepEqual(native.image, {
    file: `npm/native/${compiler.nodeFile}`,
    bytes: compiler.bytes,
    sha256: compiler.sha256,
  });
}

/**
 * Every other tracked byte still has to be pristine. The three admitted files
 * require exact before/after producer custody and cannot change during SDK work.
 */
export function verifyCurrentGeneratedSources(receipts: readonly GeneratedSourceReceipt[]): void {
  assert.equal(git(["rev-parse", "HEAD"]).toString().trim(), receipts[0]?.source);
  const npm = ordinaryDirectory(repositoryRoot(), "npm");
  ordinaryDirectory(npm, "native");
  ordinaryDirectory(npm, "fresco-native");
  const admitted = new Set(receipts.flatMap((receipt) => receipt.files.map((entry) => entry.file)));
  const changed = git(["diff", "--name-only", "-z", "HEAD", "--"]).toString().split("\0");
  assert.deepEqual(
    changed.filter((file) => file && !admitted.has(file)),
    [],
  );
  for (const receipt of receipts) {
    for (const entry of receipt.files)
      assert.deepEqual(generatedFileImage(entry.file), entry.after, entry.file);
    const stat = lstatSync(receipt.image.file);
    assert(stat.isFile() && !stat.isSymbolicLink(), receipt.image.file);
    assert.deepEqual(sourceImage(readFileSync(receipt.image.file)), {
      bytes: receipt.image.bytes,
      sha256: receipt.image.sha256,
    });
  }
}

/** Reads both independently produced receipts, never a newly invented dirty-file whitelist. */
export function readGeneratedSourceCustody(
  compilerReceipt: string,
  compiler: CompilerReceipt,
  source: string,
  version: string,
  producerArtifact: string,
): readonly GeneratedSourceReceipt[] {
  assert.equal(path.basename(compilerReceipt), `build-receipt.${compiler.rustTarget}.json`);
  const nativeDirectory = path.dirname(path.resolve(compilerReceipt));
  assert.equal(path.basename(nativeDirectory), "vize-native");
  const filename = `generated-source.${compiler.rustTarget}.json`;
  // The owning action restores these original packets from the producer's
  // already sealed artifact, rather than trusting rewritable local receipts.
  const requested = path.resolve(producerArtifact);
  const container = path.dirname(requested);
  assert.equal(path.basename(container), ".artifacts");
  const declaredRoot = path.dirname(container);
  const rootStat = lstatSync(declaredRoot);
  assert(rootStat.isDirectory() && !rootStat.isSymbolicLink());
  assert.equal(
    realpathSync(declaredRoot),
    repositoryRoot(),
    "producer artifact belongs to this repository",
  );
  const artifacts = ordinaryDirectory(declaredRoot, ".artifacts");
  const sealed = ordinaryDirectory(artifacts, path.basename(requested));
  const paths = ["vize-native", "fresco-native"].map((directory) =>
    path.join(ordinaryDirectory(sealed, directory), filename),
  );
  const receipts = paths.map((file) => {
    const stat = lstatSync(file);
    assert(
      stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1,
      "independent ordinary producer receipt required",
    );
    return JSON.parse(readFileSync(file, "utf8")) as GeneratedSourceReceipt;
  });
  verifyGeneratedSourceReceipts(receipts, compiler, source, version);
  verifyCurrentGeneratedSources(receipts);
  return receipts;
}
