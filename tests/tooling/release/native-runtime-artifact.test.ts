import assert from "node:assert/strict";
import {
  cpSync,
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
import { authority, git } from "../../../tools/support/release/native-runtime/authority.ts";
import {
  compiler,
  fileImage,
  files,
  verifyRuntime,
  type CompilerReceipt,
  type RuntimeReceipt,
} from "../../../tools/support/release/native-runtime/custody.ts";
import {
  retainRuntimeArtifact,
  seedRuntimeManifestMetadata,
  validateRuntimeBootstrap,
  type RuntimeBootstrapPlan,
} from "../../../tools/support/release/npm_bootstrap/native-runtime.ts";
import { writeZip } from "../../../tools/support/archive/zip.ts";
import { admitSourceTypePackets } from "../../../tools/support/release/native-runtime/source-type-admission.ts";
import { createHash } from "node:crypto";
import {
  admitNegativePackets,
  negativeCases,
  type Diagnostic,
  type Packet,
} from "../../../tools/support/release/native-runtime/type-contract.ts";
import {
  generatedNapiFiles,
  sourceImage,
  type GeneratedSourceReceipt,
} from "../../../tools/support/github/generated-napi-source.ts";

/** Synthetic packets exercise the admission verifier; actual Vue packets come only from Actions. */
function authoredTypePackets(): Packet {
  return {
    format: "vize.native-runtime.type-diagnostics",
    formatVersion: 1,
    typescript: "6.0.3",
    diagnostics: negativeCases.map((expected) => {
      const source = readFileSync(
        path.join("tools/fixtures/native-runtime-consumer", expected.file),
        "utf8",
      );
      let start = -1;
      for (let index = 0; index <= expected.occurrence; index++)
        start = source.indexOf(expected.token, start + 1);
      assert(start >= 0);
      return {
        file: expected.file,
        start,
        end: start + expected.token.length,
        text: expected.token,
        code: expected.code,
        category: 1,
        message:
          "message" in expected
            ? expected.message
            : {
                text: expected.messagePrefix + "Readonly<NativeTextProps>'.",
                code: expected.code,
                category: 1,
                next: [
                  {
                    text: "Property 'text' is missing in type '{}' but required in type 'Readonly<NativeTextProps>'.",
                    code: 2741,
                    category: 1,
                  },
                ],
              },
      };
    }),
  };
}

/** Inert metadata fixtures test custody; only Actions executes real native images and UIKit. */
function fixture(t: TestContext) {
  const selected = authority();
  assert(selected.directory);
  const root = mkdtempSync(path.join(os.tmpdir(), "vize-sdk-custody-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sdk = path.join(root, "package");
  cpSync(selected.directory, sdk, {
    recursive: true,
    filter: (file) =>
      !path
        .relative(selected.directory!, file)
        .split(path.sep)
        .some((part) => ["node_modules", "dist", ".build", ".swiftpm"].includes(part)),
  });
  mkdirSync(path.join(sdk, "dist"));
  const manifest = JSON.parse(readFileSync(path.join(sdk, "package.json"), "utf8")) as {
    version: string;
    exports: Record<string, string | Record<string, string>>;
  };
  for (const target of Object.values(manifest.exports))
    for (const file of typeof target === "string" ? [target] : Object.values(target)) {
      if (file === "./package.json") continue;
      mkdirSync(path.dirname(path.join(sdk, file)), { recursive: true });
      writeFileSync(path.join(sdk, file), "export {};\n");
    }
  const token = "a".repeat(32);
  const native = path.join(root, "vize-vitrine.linux-x64-gnu.node");
  writeFileSync(native, `inert custody fixture ${token}`);
  const image = fileImage(native);
  const nativeReceipt: CompilerReceipt = {
    schema: "vize.nativeBuildReceipt.v1",
    source: selected.source,
    releaseVersion: manifest.version,
    rustTarget: "x86_64-unknown-linux-gnu",
    nodeFile: "vize-vitrine.linux-x64-gnu.node",
    ...image,
    nativeBuildToken: token,
  };
  const generatedSources: GeneratedSourceReceipt[] = ["npm/native", "npm/fresco-native"].map(
    (directory) => ({
      format: "vize.generated-napi-source",
      formatVersion: 1,
      source: selected.source,
      releaseVersion: manifest.version,
      rustTarget: "x86_64-unknown-linux-gnu",
      directory,
      invocationToken: directory === "npm/native" ? token : "b".repeat(32),
      image:
        directory === "npm/native"
          ? { file: `npm/native/${path.basename(native)}`, ...image }
          : {
              file: "npm/fresco-native/vize-fresco.linux-x64-gnu.node",
              ...sourceImage(Buffer.from("inert generated-source custody fixture")),
            },
      files: generatedNapiFiles[directory]!.map((file) => {
        const relative = `${directory}/${file}`;
        const before = sourceImage(git(["show", `${selected.source}:${relative}`]));
        return { file: relative, before, after: before };
      }),
    }),
  );
  const sources = ["NativeButton", "NativeText", "NativeView"].map((name) => ({
    file: `src/components/${name}.vue`,
    sha256: fileImage(path.join(sdk, `src/components/${name}.vue`)).sha256,
  }));
  writeFileSync(
    path.join(sdk, "dist/sfc-build.json"),
    JSON.stringify({ compilerBuildToken: token, sources }),
  );
  const receipt = (): RuntimeReceipt => ({
    format: "vize.native-runtime.producer",
    formatVersion: 1,
    source: selected.source,
    directory: selected.directory!,
    compiler: nativeReceipt,
    generatedSources,
    manifestState: "before-publish-preparation",
    manifest: fileImage(path.join(sdk, "package.json")),
    files: files(sdk),
  });
  return { ...selected, root, sdk, native, nativeReceipt, receipt };
}

test("SDK custody retains the whole immutable source, ordinary exports, and independently identified compiler", (t) => {
  const f = fixture(t);
  verifyRuntime(f.sdk, f.receipt(), f.source, f.directory!);
  compiler(f.nativeReceipt, f.native, f.source, f.nativeReceipt.releaseVersion);
  assert.throws(() => verifyRuntime(f.sdk, f.receipt(), "f".repeat(40), f.directory!));
  assert.throws(() =>
    compiler(
      { ...f.nativeReceipt, nativeBuildToken: "b".repeat(32) },
      f.native,
      f.source,
      f.nativeReceipt.releaseVersion,
    ),
  );
});

test("recomputed file hashes cannot admit changed Swift source or missing published entrypoints", (t) => {
  const f = fixture(t);
  const swift = path.join(f.sdk, "ios/Sources/NativeHostViewController.swift");
  const original = readFileSync(swift);
  writeFileSync(swift, Buffer.concat([original, Buffer.from("\n// foreign source\n")]));
  assert.throws(() => verifyRuntime(f.sdk, f.receipt(), f.source, f.directory!));
  writeFileSync(swift, original);
  rmSync(path.join(f.sdk, "dist/index.mjs"));
  assert.throws(() => verifyRuntime(f.sdk, f.receipt(), f.source, f.directory!));
});

test("missing and duplicate primitive receipts and symlink payloads refuse", (t) => {
  const f = fixture(t);
  const file = path.join(f.sdk, "dist/sfc-build.json");
  const receipt = JSON.parse(readFileSync(file, "utf8")) as { sources: unknown[] };
  receipt.sources[1] = receipt.sources[0];
  writeFileSync(file, JSON.stringify(receipt));
  assert.throws(() => verifyRuntime(f.sdk, f.receipt(), f.source, f.directory!));
  symlinkSync(path.join(f.root, "outside"), path.join(f.sdk, "foreign-link"));
  assert.throws(() => files(f.sdk));
});

test("immutable pre-SDK inventory stays separate from the new declaration", () => {
  const parent = "cd2b3719b975c6aaa5873c39815fdc510412d0bc";
  // The historical source object is retained by the original qualification chain.
  const old = authority(parent);
  const current = authority();
  assert.equal(old.directory, undefined);
  assert.equal(old.directories.length, 19);
  assert.equal(current.directories.length, 20);
  assert.equal(current.directory, "npm/native-runtime");
  assert.equal(
    git(["show", `${parent}:.github/workflows/release.yml`]).includes(
      Buffer.from("npm/native-runtime"),
    ),
    false,
  );
});

test("SDK archive digest and traversal controls run before any payload is accepted", async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), "vize-sdk-archive-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
  const archive = writeZip([{ name: "../escape", data: "outside" }]);
  globalThis.fetch = (() =>
    Promise.resolve(new Response(Uint8Array.from(archive)))) as typeof fetch;
  const identity = {
    id: "1",
    digest: "sha256:" + createHash("sha256").update(archive).digest("hex"),
  };
  await assert.rejects(
    retainRuntimeArtifact(
      { ...identity, digest: "sha256:" + "f".repeat(64) },
      "inert-read-only-test-token",
      path.join(root, "digest"),
    ),
  );
  await assert.rejects(
    retainRuntimeArtifact(identity, "inert-read-only-test-token", path.join(root, "traversal")),
  );
});

test("SDK bootstrap refuses skipped UIKit, mixed compiler roles, and changed prepared payloads", (t) => {
  const f = fixture(t);
  // Archived real diagnostics/maps exercise this inert metadata fixture; only
  // Actions supplies actual installed compiler, Vue and UIKit qualification.
  const original = JSON.parse(
    readFileSync(
      new URL("../../_fixtures/native-runtime/declaration-origins-bbe.json", import.meta.url),
      "utf8",
    ),
  ) as {
    assets: Record<string, string>;
    installed: Packet;
    source: Packet;
  };
  for (const [file, contents] of Object.entries(original.assets)) {
    const destination = path.join(f.sdk, file);
    if (file === "src/host-contract.ts") assert.equal(readFileSync(destination, "utf8"), contents);
    else writeFileSync(destination, contents);
  }
  const read = (file: string) => readFileSync(path.join(f.sdk, file));
  const negativeTypeAdmission = admitSourceTypePackets(
    original.installed,
    original.source,
    {
      files: f.receipt().files,
      installed: read,
      canonical: read,
      oracle: () => read("src/host-contract.ts"),
    },
    (file) => readFileSync(path.join("tools/fixtures/native-runtime-consumer", file), "utf8"),
  );
  const stage = path.join(f.root, "stage");
  for (const directory of ["sdk", "native", "ui"])
    mkdirSync(path.join(stage, directory), { recursive: true });
  cpSync(f.sdk, path.join(stage, "sdk/package"), { recursive: true });
  writeFileSync(path.join(stage, "sdk/receipt.json"), JSON.stringify(f.receipt()));
  cpSync(f.native, path.join(stage, "native", f.nativeReceipt.nodeFile));
  writeFileSync(
    path.join(stage, "native/build-receipt.x86_64-unknown-linux-gnu.json"),
    JSON.stringify(f.nativeReceipt),
  );
  const appCompiler = {
    ...f.nativeReceipt,
    rustTarget: "aarch64-apple-darwin",
    nodeFile: "vize-vitrine.darwin-arm64.node",
    sha256: "d".repeat(64),
    nativeBuildToken: "b".repeat(32),
  };
  const ui = {
    format: "vize.native-runtime.installed-simulator-qualification",
    source: f.source,
    packetTests: 19,
    nativeInteractionTests: 3,
    releaseDevelopmentRefusalTests: 1,
    sdkPrimitivesCompiler: f.nativeReceipt,
    applicationCompiler: appCompiler,
  };
  const uiFile = path.join(stage, "ui/qualification.json");
  writeFileSync(uiFile, JSON.stringify(ui));
  const summary = (count: number) => ({
    result: "Passed",
    totalTestCount: count,
    passedTests: count,
    failedTests: 0,
    skippedTests: 0,
    expectedFailures: 0,
  });
  const interactionFile = path.join(stage, "ui/interaction-summary.json");
  writeFileSync(interactionFile, JSON.stringify(summary(3)));
  writeFileSync(
    path.join(stage, "ui/release-interaction-summary.json"),
    JSON.stringify(summary(1)),
  );
  writeFileSync(
    path.join(stage, "ui/packet-tests.xml"),
    "<testsuite>" + "<testcase/>".repeat(19) + "</testsuite>",
  );
  writeFileSync(
    path.join(stage, "ui/installed-consumer.json"),
    JSON.stringify({
      source: f.source,
      positiveSfcTypes: true,
      negativeTypeAdmission,
    }),
  );
  const artifact = { id: "1", digest: "sha256:" + "c".repeat(64) };
  const plan: RuntimeBootstrapPlan = {
    candidateSha: f.source,
    directory: f.directory!,
    artifacts: { sdk: artifact, native: { ...artifact, id: "2" }, ui: { ...artifact, id: "3" } },
  };
  seedRuntimeManifestMetadata(plan, stage);
  validateRuntimeBootstrap(plan, stage, false);
  const installedFile = path.join(stage, "ui/installed-consumer.json");
  const originalConsumer = readFileSync(installedFile, "utf8");
  const forged = JSON.parse(originalConsumer) as {
    negativeTypeAdmission: { sourceOriginInstalledPacket: { diagnostics: { message: unknown }[] } };
  };
  forged.negativeTypeAdmission.sourceOriginInstalledPacket.diagnostics[0]!.message =
    "forged mapped admission";
  writeFileSync(installedFile, JSON.stringify(forged));
  assert.throws(() => validateRuntimeBootstrap(plan, stage, true));
  const downgraded = JSON.parse(originalConsumer) as { negativeTypeAdmission: unknown };
  downgraded.negativeTypeAdmission = admitNegativePackets(
    original.source,
    original.source,
    (file) => readFileSync(path.join("tools/fixtures/native-runtime-consumer", file), "utf8"),
  );
  writeFileSync(installedFile, JSON.stringify(downgraded));
  assert.throws(() => validateRuntimeBootstrap(plan, stage, true));
  writeFileSync(installedFile, originalConsumer);
  writeFileSync(interactionFile, JSON.stringify({ ...summary(3), skippedTests: 1 }));
  assert.throws(() => validateRuntimeBootstrap(plan, stage, true));
  writeFileSync(interactionFile, JSON.stringify(summary(3)));
  writeFileSync(uiFile, JSON.stringify({ ...ui, applicationCompiler: f.nativeReceipt }));
  assert.throws(() => validateRuntimeBootstrap(plan, stage, true));
  writeFileSync(uiFile, JSON.stringify(ui));
  writeFileSync(
    path.join(stage, f.directory!, "ios/Sources/NativeHostViewController.swift"),
    "foreign prepared Swift",
  );
  assert.throws(() => validateRuntimeBootstrap(plan, stage, true));
});

test("negative type admission rejects same-count wrong causes, locations, and complete message chains", () => {
  const expected = authoredTypePackets();
  const fixture = (file: string) =>
    readFileSync(path.join("tools/fixtures/native-runtime-consumer", file), "utf8");
  admitNegativePackets(expected, expected, fixture);
  for (const change of [
    (item: Diagnostic) => ({ ...item, code: 2307, message: "Cannot find module 'unrelated'." }),
    (item: Diagnostic) => ({ ...item, start: item.start + 1 }),
    (item: Diagnostic) => ({ ...item, end: item.end + 1 }),
    (item: Diagnostic) => ({
      ...item,
      message: {
        text: typeof item.message === "string" ? item.message : item.message.text,
        code: item.code,
        category: 1,
        next: [{ text: "foreign nested chain", code: item.code, category: 1 }],
      },
    }),
  ]) {
    const changed = {
      ...expected,
      diagnostics: [{ ...change(expected.diagnostics[0]!) }, ...expected.diagnostics.slice(1)],
    };
    assert.throws(() => admitNegativePackets(changed, expected, fixture));
    assert.throws(() => admitNegativePackets(changed, changed, fixture));
  }
});
