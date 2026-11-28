import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import {
  beginGeneratedNapiSource,
  finishGeneratedNapiSource,
  generatedNapiFiles,
  sourceImage,
  type GeneratedSourceReceipt,
} from "../../../tools/support/github/generated-napi-source.ts";
import type { CompilerReceipt } from "../../../tools/support/release/native-runtime/custody.ts";
import {
  readGeneratedSourceCustody,
  verifyCurrentGeneratedSources,
  verifyGeneratedSourceReceipts,
} from "../../../tools/support/release/native-runtime/source-custody.ts";

/** Inert output bytes test admission; actual compiler and UIKit execution remain Actions gates. */
function fixture(t: TestContext) {
  const original = process.cwd();
  const root = mkdtempSync(path.join(os.tmpdir(), "native-generated-source-"));
  process.chdir(root);
  t.after(() => {
    process.chdir(original);
    rmSync(root, { recursive: true, force: true });
  });
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  git("init", "--quiet");
  for (const [directory, files] of Object.entries(generatedNapiFiles)) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(`${directory}/package.json`, JSON.stringify({ version: "0.474.0" }));
    for (const file of files) writeFileSync(`${directory}/${file}`, `// canonical ${file}\n`);
  }
  writeFileSync("unrelated.ts", "export const unchanged = true;\n");
  git("add", ".");
  git(
    "-c",
    "user.name=Source custody",
    "-c",
    "user.email=custody@example.test",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--quiet",
    "-m",
    "fixture",
  );
  const source = git("rev-parse", "HEAD");
  const version = "0.474.0";
  const target = "x86_64-unknown-linux-gnu";
  const compilerFile = path.join(root, ".artifacts/vize-native", `build-receipt.${target}.json`);
  const receipts = Object.entries(generatedNapiFiles).map(([directory, files], index) => {
    const name = index === 0 ? "vize-native" : "fresco-native";
    const token = (index === 0 ? "a" : "b").repeat(32);
    const output = path.join(root, `.artifacts/${name}/generated-source.${target}.json`);
    const context = beginGeneratedNapiSource(directory, target, {
      ...process.env,
      VIZE_RELEASE_VERSION: version,
      VIZE_NATIVE_BUILD_TOKEN: token,
      VIZE_NATIVE_GENERATED_SOURCE_RECEIPT: output,
    });
    for (const file of files) writeFileSync(`${directory}/${file}`, `// producer ${file}\n`);
    const crate = index === 0 ? "vize_vitrine" : "vize_fresco";
    const image = `${directory}/${index === 0 ? "vize-vitrine" : "vize-fresco"}.linux-x64-gnu.node`;
    writeFileSync(image, index === 0 ? `inert compiler ${token}` : "inert Fresco output");
    finishGeneratedNapiSource(context, crate);
    return JSON.parse(readFileSync(output, "utf8")) as GeneratedSourceReceipt;
  });
  const native = receipts[0]!;
  const compiler: CompilerReceipt = {
    schema: "vize.nativeBuildReceipt.v1",
    source,
    releaseVersion: version,
    rustTarget: target,
    nodeFile: "vize-vitrine.linux-x64-gnu.node",
    bytes: native.image.bytes,
    sha256: native.image.sha256,
    nativeBuildToken: native.invocationToken,
  };
  return { root, source, version, compiler, compilerFile, receipts };
}

test("same-invocation producer packets admit exactly the three generated files", (t) => {
  const f = fixture(t);
  assert.deepEqual(
    readGeneratedSourceCustody(f.compilerFile, f.compiler, f.source, f.version),
    f.receipts,
  );
  assert.deepEqual(
    f.receipts.map((receipt) => receipt.files.map((entry) => entry.file)),
    [["npm/native/index.d.ts", "npm/native/index.js"], ["npm/fresco-native/index.js"]],
  );
  writeFileSync("unrelated.ts", "export const unchanged = false;\n");
  assert.throws(() => verifyCurrentGeneratedSources(f.receipts));
});

test("foreign, missing, duplicate, mixed-source and recomputed-before packets refuse", (t) => {
  const f = fixture(t);
  const admit = (receipts: readonly GeneratedSourceReceipt[]) =>
    verifyGeneratedSourceReceipts(receipts, f.compiler, f.source, f.version);
  for (const mutate of [
    (r: GeneratedSourceReceipt[]) => r.slice(0, 1),
    (r: GeneratedSourceReceipt[]) => [r[0]!, r[0]!],
    (r: GeneratedSourceReceipt[]) => [{ ...r[0]!, source: "f".repeat(40) }, r[1]!],
    (r: GeneratedSourceReceipt[]) => [{ ...r[0]!, invocationToken: "c".repeat(32) }, r[1]!],
    (r: GeneratedSourceReceipt[]) => [
      { ...r[0]!, files: [...r[0]!.files, r[0]!.files[0]!] },
      r[1]!,
    ],
    (r: GeneratedSourceReceipt[]) => [
      {
        ...r[0]!,
        files: [
          { ...r[0]!.files[0]!, before: sourceImage(Buffer.from("changed")) },
          r[0]!.files[1]!,
        ],
      },
      r[1]!,
    ],
  ])
    assert.throws(() => admit(mutate(structuredClone(f.receipts))));
});

test("post-producer byte, mode, image and symlink changes cannot pass current custody", (t) => {
  const f = fixture(t);
  const file = "npm/native/index.js";
  const original = readFileSync(file);
  writeFileSync(file, "// changed after producer\n");
  assert.throws(() => verifyCurrentGeneratedSources(f.receipts));
  writeFileSync(file, original);
  chmodSync(file, 0o755);
  assert.throws(() => verifyCurrentGeneratedSources(f.receipts));
  chmodSync(file, 0o644);
  rmSync(file);
  symlinkSync("index.d.ts", file);
  assert.throws(() => verifyCurrentGeneratedSources(f.receipts));
  rmSync(file);
  writeFileSync(file, original);
  writeFileSync(f.receipts[1]!.image.file, "foreign Fresco image");
  assert.throws(() => verifyCurrentGeneratedSources(f.receipts));
});
