import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { parse } from "yaml";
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
  const producerArtifact = path.join(root, ".artifacts/sealed-generated-source");
  for (const name of ["vize-native", "fresco-native"]) {
    mkdirSync(path.join(producerArtifact, name), { recursive: true });
    const filename = `generated-source.${target}.json`;
    copyFileSync(
      path.join(root, ".artifacts", name, filename),
      path.join(producerArtifact, name, filename),
    );
  }
  return { root, source, version, compiler, compilerFile, producerArtifact, receipts };
}

test("same-invocation producer packets admit exactly the three generated files", (t) => {
  const f = fixture(t);
  assert.deepEqual(
    readGeneratedSourceCustody(f.compilerFile, f.compiler, f.source, f.version, f.producerArtifact),
    f.receipts,
  );
  assert.deepEqual(
    f.receipts.map((receipt) => receipt.files.map((entry) => entry.file)),
    [["npm/native/index.d.ts", "npm/native/index.js"], ["npm/fresco-native/index.js"]],
  );
  writeFileSync("unrelated.ts", "export const unchanged = false;\n");
  assert.throws(() => verifyCurrentGeneratedSources(f.receipts));
});

test("rewritten local producer hashes cannot replace the immutable generation packets", (t) => {
  const f = fixture(t);
  const foreign = Buffer.from("// changed after the producer artifact was sealed\n");
  writeFileSync("npm/native/index.js", foreign);
  const local = structuredClone(f.receipts[0]!);
  const files = local.files.map((entry) =>
    entry.file === "npm/native/index.js" ? { ...entry, after: sourceImage(foreign) } : entry,
  );
  writeFileSync(
    path.join(f.root, ".artifacts/vize-native/generated-source.x86_64-unknown-linux-gnu.json"),
    JSON.stringify({ ...local, files }),
  );
  assert.throws(() =>
    readGeneratedSourceCustody(f.compilerFile, f.compiler, f.source, f.version, f.producerArtifact),
  );
});

test("SDK work cannot move the checkout away from the recorded producer source", (t) => {
  const f = fixture(t);
  execFileSync("git", [
    "-c",
    "user.name=Source custody",
    "-c",
    "user.email=custody@example.test",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--allow-empty",
    "--quiet",
    "-m",
    "source drift",
  ]);
  assert.throws(() => verifyCurrentGeneratedSources(f.receipts));
});

test("a sealed packet directory cannot redirect to rewritten mutable producer receipts", (t) => {
  const f = fixture(t);
  const foreign = Buffer.from("// substituted after the original artifact was sealed\n");
  writeFileSync("npm/native/index.js", foreign);
  const local = structuredClone(f.receipts[0]!);
  const files = local.files.map((entry) =>
    entry.file === "npm/native/index.js" ? { ...entry, after: sourceImage(foreign) } : entry,
  );
  writeFileSync(
    path.join(f.root, ".artifacts/vize-native/generated-source.x86_64-unknown-linux-gnu.json"),
    JSON.stringify({ ...local, files }),
  );
  const sealedDirectory = path.join(f.producerArtifact, "vize-native");
  rmSync(sealedDirectory, { recursive: true });
  symlinkSync(path.join(f.root, ".artifacts/vize-native"), sealedDirectory, "dir");
  assert.throws(() =>
    readGeneratedSourceCustody(f.compilerFile, f.compiler, f.source, f.version, f.producerArtifact),
  );
});

test("a sealed receipt cannot share a mutable producer inode", (t) => {
  const f = fixture(t);
  const filename = "generated-source.x86_64-unknown-linux-gnu.json";
  const mutable = path.join(f.root, ".artifacts/vize-native", filename);
  const sealed = path.join(f.producerArtifact, "vize-native", filename);
  rmSync(sealed);
  linkSync(mutable, sealed);
  const foreign = Buffer.from("// changed while the sealed packet aliases a mutable inode\n");
  writeFileSync("npm/native/index.js", foreign);
  const packet = structuredClone(f.receipts[0]!);
  const files = packet.files.map((entry) =>
    entry.file === "npm/native/index.js" ? { ...entry, after: sourceImage(foreign) } : entry,
  );
  writeFileSync(mutable, JSON.stringify({ ...packet, files }));
  assert.throws(() =>
    readGeneratedSourceCustody(f.compilerFile, f.compiler, f.source, f.version, f.producerArtifact),
  );
});

for (const boundary of ["sealed-root", "artifacts-parent"] as const) {
  test(`the ${boundary} directory must remain ordinary even when packet bytes match`, (t) => {
    const f = fixture(t);
    const directory =
      boundary === "sealed-root" ? f.producerArtifact : path.join(f.root, ".artifacts");
    const moved = path.join(f.root, `.${boundary}-original`);
    renameSync(directory, moved);
    symlinkSync(moved, directory, "dir");
    assert.throws(() =>
      readGeneratedSourceCustody(
        f.compilerFile,
        f.compiler,
        f.source,
        f.version,
        f.producerArtifact,
      ),
    );
  });
}

test("current source directories cannot redirect identical loader bytes", (t) => {
  const f = fixture(t);
  const directory = path.join(f.root, "npm/native");
  const moved = path.join(f.root, "native-directory-original");
  renameSync(directory, moved);
  symlinkSync(moved, directory, "dir");
  assert.throws(() => verifyCurrentGeneratedSources(f.receipts));
});

test("the owning actions seal both producer packets before the SDK restores and consumes them", () => {
  type Step = {
    name?: string;
    uses?: string;
    if?: string;
    run?: string;
    with?: Record<string, unknown>;
  };
  const steps = (name: string) =>
    (
      parse(readFileSync(`.github/actions/${name}/action.yml`, "utf8")) as {
        runs: { steps: Step[] };
      }
    ).runs.steps;
  const producer = steps("build-release-native");
  const seal = producer.find(
    (step) => step.name === "Seal the GNU producer's generated source packets",
  );
  assert(seal);
  assert.deepEqual(
    producer
      .filter(
        (step) =>
          step.name === "Build vize-native" || step.name === "Build fresco-native" || step === seal,
      )
      .map((step) => step.name),
    [
      "Build vize-native",
      "Build fresco-native",
      "Seal the GNU producer's generated source packets",
    ],
  );
  assert.equal(seal.uses?.split("@")[0], "actions/upload-artifact");
  assert.equal(
    seal.if,
    "inputs.upload-artifacts == 'true' && inputs.target == 'x86_64-unknown-linux-gnu'",
  );
  assert.equal(seal.with?.name, "native-generated-source-x86_64-unknown-linux-gnu");
  assert.deepEqual(String(seal.with?.path).trim().split("\n"), [
    ".artifacts/vize-native/generated-source.x86_64-unknown-linux-gnu.json",
    ".artifacts/fresco-native/generated-source.x86_64-unknown-linux-gnu.json",
  ]);
  const sdk = steps("build-native-runtime");
  const restore = sdk.findIndex((step) => step.uses?.split("@")[0] === "actions/download-artifact");
  const build = sdk.findIndex(
    (step) => step.name === "Build the canonical runtime from the verified existing compiler",
  );
  assert(restore >= 0 && restore < build);
  assert.deepEqual(sdk[restore]!.with, {
    name: "native-generated-source-x86_64-unknown-linux-gnu",
    path: ".artifacts/native-generated-source",
  });
  assert.equal(
    sdk[build]!.run,
    'node tools/support/release/native-runtime/build.ts "$NATIVE_RUNTIME_COMPILER_RECEIPT" .artifacts/native-runtime-package .artifacts/native-generated-source',
  );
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
