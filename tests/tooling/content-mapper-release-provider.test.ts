import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  hash,
  validateAuthority,
  validateProducer,
} from "../../tools/benchmarks/scripts/content-mapper-provider-custody.ts";
import {
  PRIVATE_BINDINGS,
  PRIVATE_EMITTERS,
  PRIVATE_RELEASE_RECIPE,
  PRIVATE_SDK,
  privateBindingPatch,
  validatePrivateReleasePackages,
  validatePrivateSource,
} from "../../tools/benchmarks/scripts/content-mapper-release-provider.ts";

const blob = (text: string) =>
  createHash("sha1")
    .update(`blob ${Buffer.byteLength(text)}\0${text}`)
    .digest("hex");
function fixture(): any {
  const bindings = {
    "npm/native/index.d.ts": {
      beforeText: "export declare const version: 1;\n",
      afterText: "export declare const version: 2;\n",
    },
    "npm/native/index.js": {
      beforeText: "exports.version = 1;\n",
      afterText: "exports.version = 2;\n",
    },
  } as Record<string, any>;
  for (const value of Object.values(bindings))
    Object.assign(value, {
      beforeSha256: hash(value.beforeText),
      afterSha256: hash(value.afterText),
    });
  // Independent full-index one-line patch golden, not a call to the validator's reconstruction.
  const patch = PRIVATE_BINDINGS.map((file) => {
    const { beforeText, afterText } = bindings[file];
    return `diff --git a/${file} b/${file}\nindex ${blob(beforeText)}..${blob(afterText)} 100644\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-${beforeText}+${afterText}`;
  }).join("");
  const sdkText = Object.fromEntries(
    PRIVATE_SDK.map((file, index) => [file, `export type Helper${index} = unknown;\n`]),
  );
  const sourceConfiguration = {
    schema: "vize.private-release-source.v1",
    source: "a".repeat(40),
    tree: "b".repeat(40),
    releaseSource: "c".repeat(40),
    version: "0.474.0",
    sourceFiles: Object.fromEntries(
      [
        "Cargo.toml",
        "npm/cli/package.json",
        "npm/native/package.json",
        "tools/support/github/build-napi-package.ts",
        "tools/support/github/native-build-receipt.ts",
        "npm/native/scripts/sync-entrypoint.mjs",
        ...PRIVATE_BINDINGS,
      ].map((file) => [file, bindings[file]?.beforeSha256 ?? hash(file)]),
    ),
    sdkSources: Object.fromEntries(PRIVATE_SDK.map((file) => [file, hash(sdkText[file]!)])),
    emitterSources: Object.fromEntries(PRIVATE_EMITTERS.map((file) => [file, hash(file)])),
  };
  const image = {
    filename: "vize-vitrine.linux-x64-gnu.node",
    sha256: "d".repeat(64),
    bytes: 123,
    token: "e".repeat(32),
  };
  const authority = {
    schema: "vize.existing-mapper-provider.v1",
    ready: true,
    repository: "ubugeeei-prod/vize",
    sourceHead: sourceConfiguration.source,
    source: sourceConfiguration.source,
    tree: sourceConfiguration.tree,
    releaseSource: sourceConfiguration.releaseSource,
    runId: 7,
    attempt: 1,
    artifact: {
      id: 9,
      name: `private-release-mapper-${sourceConfiguration.source}-7-1`,
      digest: `sha256:${hash("zip")}`,
    },
    members: Object.fromEntries(
      [
        "source",
        "producer",
        "archive-platform",
        "archive-native",
        "archive-cli",
        "release-build",
        "private-build",
      ].map((key) => [key, { path: `${key}.json`, sha256: hash(key) }]),
    ),
    packs: Object.fromEntries(
      ["platform", "native", "cli"].map((key) => [
        key,
        { filename: `${key}.tgz`, sha256: hash(key), integrity: "sha512-YQ==" },
      ]),
    ),
    image,
    emitterSources: sourceConfiguration.emitterSources,
    buildProfile: "private release; no publication",
    providerKind: "private-release",
    producerDriver: "f".repeat(40),
    privateSource: sourceConfiguration,
  };
  const privateBuild = {
    schema: "vize.private-linux-release-build.v1",
    sourceConfiguration,
    producerDriver: authority.producerDriver,
    recipe: structuredClone(PRIVATE_RELEASE_RECIPE),
    initialWorkingDiff: hash(""),
    workingDiff: hash(patch),
    toolchain: {
      rustc: "rustc 1.100.0 (synthetic observer fixture)\n",
      cargo: "cargo 1.100.0 (fixture)\n",
      node: "v24.14.1",
      nodeSha256: hash("node"),
    },
    bindings,
    workingPatch: patch,
  };
  const source = {
    source: authority.source,
    tree: authority.tree,
    workingDiff: hash(patch),
    producerNode: "v24.14.1",
  };
  const producer = {
    schema: "vize.native-image-build-token.v1",
    source: authority.source,
    runId: "7",
    runAttempt: "1",
    platform: "linux",
    arch: "x64",
    node: "v24.14.1",
    identity: { kind: "native", token: image.token },
    binary: { filename: image.filename, sha256: image.sha256, bytes: image.bytes },
  };
  const releaseBuild = {
    schema: "vize.nativeBuildReceipt.v1",
    source: authority.source,
    releaseVersion: "0.474.0",
    rustTarget: "x86_64-unknown-linux-gnu",
    nodeFile: image.filename,
    bytes: image.bytes,
    sha256: image.sha256,
    nativeBuildToken: image.token,
  };
  return { authority, privateBuild, source, producer, releaseBuild, sdkText };
}

test("private release requires the exact descriptor and recipe without changing clean source-check admission", () => {
  const value = fixture();
  validatePrivateSource(value.authority.privateSource);
  validateAuthority(value.authority);
  assert.equal(privateBindingPatch(value.privateBuild.bindings), value.privateBuild.workingPatch);
  validateProducer(
    value.authority,
    value.source,
    value.producer,
    value.releaseBuild,
    value.privateBuild,
  );
  for (const mutate of [
    (v: any) => {
      v.authority.privateSource.allowDirty = true;
    },
    (v: any) => {
      delete v.authority.privateSource.sdkSources[PRIVATE_SDK[0]];
    },
    (v: any) => {
      v.authority.privateSource.sdkSources["npm/cli/unknown.d.ts"] = hash("unknown");
    },
    (v: any) => {
      v.authority.skipSDK = true;
    },
    (v: any) => {
      v.authority.providerKind = "unknown";
    },
    (v: any) => {
      delete v.authority.members["release-build"];
    },
  ]) {
    const changed = structuredClone(value);
    mutate(changed);
    assert.throws(() => validateAuthority(changed.authority));
  }
  const legacy = structuredClone(value.authority);
  delete legacy.providerKind;
  delete legacy.producerDriver;
  delete legacy.privateSource;
  legacy.artifact.name = `source-child-props-${legacy.source}-7-1`;
  validateAuthority(legacy);
  validateProducer(legacy, { ...value.source, workingDiff: hash("") }, value.producer);
  assert.throws(
    () => validateProducer(legacy, value.source, value.producer),
    /tracked source changes/u,
  );
});

test("generated bindings cannot hide a third tracked file, a changed preimage, profile or image mismatch", () => {
  for (const mutate of [
    (v: any) => {
      v.privateBuild.workingPatch += "diff --git a/Cargo.toml b/Cargo.toml\n+unreviewed\n";
      v.privateBuild.workingDiff = v.source.workingDiff = hash(v.privateBuild.workingPatch);
    },
    (v: any) => {
      v.privateBuild.bindings["Cargo.toml"] = structuredClone(
        v.privateBuild.bindings[PRIVATE_BINDINGS[0]],
      );
    },
    (v: any) => {
      v.privateBuild.bindings[PRIVATE_BINDINGS[0]].beforeSha256 = hash("different original");
    },
    (v: any) => {
      v.privateBuild.initialWorkingDiff = hash("dirty before build");
    },
    (v: any) => {
      v.privateBuild.recipe.profile.lto = "thin";
    },
    (v: any) => {
      delete v.privateBuild.recipe.syncCommand;
    },
    (v: any) => {
      delete v.authority.privateSource.sourceFiles["npm/native/scripts/sync-entrypoint.mjs"];
    },
    (v: any) => {
      v.privateBuild.recipe.profileEnvironment.CARGO_PROFILE_RELEASE_DEBUG = "true";
    },
    (v: any) => {
      v.privateBuild.toolchain.rustc = "rustc 1.99.0";
    },
    (v: any) => {
      v.privateBuild.allowDirty = true;
    },
    (v: any) => {
      v.releaseBuild.rustTarget = "x86_64-unknown-linux-musl";
    },
    (v: any) => {
      v.releaseBuild.nativeBuildToken = "0".repeat(32);
    },
    (v: any) => {
      v.producer.binary.sha256 = hash("another image");
    },
  ]) {
    const value = fixture();
    mutate(value);
    assert.throws(() =>
      validateProducer(
        value.authority,
        value.source,
        value.producer,
        value.releaseBuild,
        value.privateBuild,
      ),
    );
  }
});

test("actual private package members must preserve the frozen SDK, default command and generated native bindings", (t) => {
  const stage = mkdtempSync(join(tmpdir(), "vize-private-release-packs-"));
  t.after(() => rmSync(stage, { recursive: true, force: true }));
  mkdirSync(join(stage, "packs"));
  const value = fixture();
  writeFileSync(join(stage, "private-build.json"), JSON.stringify(value.privateBuild));
  const pack = (name: string, entries: Record<string, string>) =>
    execFileSync("python3", [
      "-c",
      `
import io, json, sys, tarfile
with tarfile.open(sys.argv[1], 'w:gz') as tar:
    for name, text in json.loads(sys.argv[2]).items():
        data = text.encode(); info = tarfile.TarInfo(name); info.size = len(data)
        tar.addfile(info, io.BytesIO(data))
`,
      join(stage, `packs/${name}.tgz`),
      JSON.stringify(entries),
    ]);
  const cli = Object.fromEntries(
    Object.entries(value.sdkText).map(([file, text]) => [
      `package/${file.slice("npm/cli/".length)}`,
      text,
    ]),
  ) as Record<string, string>;
  cli["package/package.json"] = JSON.stringify({
    name: "vize",
    version: "0.474.0",
    typescript: { contentMapper: { exec: ["node", "./bin/vize", "content-mapper"] } },
  });
  const native = Object.fromEntries(
    PRIVATE_BINDINGS.map((file) => [
      `package/${file.slice("npm/native/".length)}`,
      value.privateBuild.bindings[file].afterText,
    ]),
  ) as Record<string, string>;
  native["package/package.json"] = JSON.stringify({ name: "@vizejs/native", version: "0.474.0" });
  pack("cli", cli);
  pack("native", native);
  pack("platform", {
    "package/package.json": JSON.stringify({
      name: "@vizejs/native-linux-x64-gnu",
      version: "0.474.0",
      main: value.authority.image.filename,
    }),
  });
  validatePrivateReleasePackages(value.authority, stage);
  pack("cli", { ...cli, "package/content-mapper-helpers.d.ts": "wrong SDK" });
  assert.throws(() => validatePrivateReleasePackages(value.authority, stage), /packed SDK/u);
  pack("cli", cli);
  pack("native", { ...native, "package/index.js": "unbound generated wrapper" });
  assert.throws(() => validatePrivateReleasePackages(value.authority, stage), /generated receipt/u);
  pack("native", native);
  const changed = JSON.parse(cli["package/package.json"]!);
  changed.typescript.contentMapper.exec.push("--different-default");
  pack("cli", { ...cli, "package/package.json": JSON.stringify(changed) });
  assert.throws(() => validatePrivateReleasePackages(value.authority, stage));
  changed.typescript.contentMapper.exec = ["node", "bin/vize", "content-mapper"];
  pack("cli", { ...cli, "package/package.json": JSON.stringify(changed) });
  assert.throws(() => validatePrivateReleasePackages(value.authority, stage));
});
