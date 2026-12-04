import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { artifactName, LAUNCHER_NAME, platformOf } from "../../tools/support/github/native-cli.ts";
import {
  assertPackageOutput,
  checkBuildReceipt,
  digest,
  nativeImageMaximum,
  pinnedReleaseCandidate,
  providerFiles,
  stageProvider,
  targets,
  type BuildReceipt,
} from "../../tools/support/editors/typescript-provider/artifacts.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = "a".repeat(40),
  token = "b".repeat(32),
  version = JSON.parse(
    fs.readFileSync(path.join(root, "npm/typescript-plugin/package.json"), "utf8"),
  ).version;
function artifact(target: string) {
  const image = Buffer.from(`controlled test image for ${target}: ${token}`);
  const receipt: BuildReceipt = {
    schema: "vize.nativeBuildReceipt.v1",
    source,
    releaseVersion: version,
    rustTarget: target,
    nodeFile: targets[target].node,
    bytes: image.length,
    sha256: digest(image),
    nativeBuildToken: token,
  };
  return { image, receipt };
}
void test("platform outputs survive the next prepublish and cannot enter another target archive", () => {
  assertPackageOutput(root, path.join(root, ".artifacts/vscode/vize-linux-x64.vsix"));
  for (const output of ["dist/vize-linux-x64.vsix", "vize-win32-x64.vsix", "native/prior.vsix"])
    assert.throws(() => assertPackageOutput(root, path.join(root, "editors/vscode", output)));
});
void test("all eight controlled native artifacts retain one exact provider inventory", () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vize native 日本語 paths "));
  try {
    const artifacts = path.join(temporary, "artifacts");
    fs.mkdirSync(artifacts);
    for (const target of Object.keys(targets)) {
      const { image, receipt } = artifact(target);
      fs.writeFileSync(path.join(artifacts, receipt.nodeFile), image);
      fs.writeFileSync(
        path.join(artifacts, `build-receipt.${target}.json`),
        JSON.stringify(receipt),
      );
    }
    const baseline = new Map();
    for (const target of Object.keys(targets)) {
      const stage = path.join(temporary, target);
      const receipt = stageProvider(root, artifacts, stage, source, target);
      baseline.set(target, receipt);
      assert.equal(receipt.targetPlatform, targets[target].platform);
      assert.deepEqual(
        fs.readdirSync(stage).filter((name) => name.endsWith(".node")),
        [targets[target].node],
      );
      for (const file of receipt.files)
        assert.equal(digest(fs.readFileSync(path.join(stage, file.path))), file.sha256);
      for (const name of providerFiles)
        assert.deepEqual(
          fs.readFileSync(path.join(stage, name)),
          fs.readFileSync(path.join(root, "npm/native", name)),
        );
    }
    fs.mkdirSync(path.join(artifacts, "cli"));
    fs.mkdirSync(path.join(artifacts, "launcher"));
    for (const target of Object.keys(targets))
      fs.writeFileSync(
        path.join(artifacts, "cli", artifactName(platformOf(target))),
        "controlled executable",
      );
    fs.writeFileSync(path.join(artifacts, "launcher", LAUNCHER_NAME), "controlled launcher");
    for (const target of Object.keys(targets)) {
      const stage = path.join(temporary, `${target}-current`);
      const receipt = stageProvider(root, artifacts, stage, source, target);
      assert.deepEqual(receipt, baseline.get(target));
      assert.deepEqual(fs.readdirSync(stage), fs.readdirSync(path.join(temporary, target)));
      for (const file of receipt.files)
        assert.equal(digest(fs.readFileSync(path.join(stage, file.path))), file.sha256);
    }
    // The actual Windows x64 release producer also emits this MSVC sidecar.
    fs.writeFileSync(
      path.join(artifacts, "launcher", "vize-content-mapper.pdb"),
      "controlled linker symbols",
    );
    for (const target of Object.keys(targets)) {
      const stage = path.join(temporary, `${target}-with-symbols`);
      const receipt = stageProvider(root, artifacts, stage, source, target);
      assert.deepEqual(receipt, baseline.get(target));
      assert.deepEqual(fs.readdirSync(stage), fs.readdirSync(path.join(temporary, target)));
      for (const file of receipt.files)
        assert.equal(digest(fs.readFileSync(path.join(stage, file.path))), file.sha256);
    }
    const target = "x86_64-unknown-linux-gnu";
    const { receipt } = artifact(target);
    fs.writeFileSync(
      path.join(artifacts, `build-receipt.${target}.json`),
      JSON.stringify({ ...receipt, sha256: "d".repeat(64) }),
    );
    assert.throws(
      () => stageProvider(root, artifacts, path.join(temporary, "tampered"), source, target),
      /Native image SHA256 changed/,
    );
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
void test("release executable companions reject foreign names, directories and links", () => {
  for (const [entry, kind, expected] of [
    ["foreign.node", "file", /Unexpected native artifact/],
    ["cli", "file", /physical directory/],
    ["launcher", "file", /physical directory/],
    ["cli/foreign", "file", /Unexpected native companion artifact/],
    ["launcher/foreign.exe", "file", /Unexpected native companion artifact/],
    ["launcher/foreign.pdb", "file", /Unexpected native companion artifact/],
    ["launcher/vize-content-mapper.pdb", "directory", /physical regular file/],
    ["launcher/vize-content-mapper.pdb", "link", /physical regular file/],
    ["cli/vize-linux-x64-gnu", "directory", /physical regular file/],
    ["cli", "link", /physical directory/],
  ] as const) {
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vize-provider-companions-"));
    try {
      const artifacts = path.join(temporary, "artifacts"),
        target = "x86_64-unknown-linux-gnu";
      fs.mkdirSync(artifacts);
      const { image, receipt } = artifact(target);
      fs.writeFileSync(path.join(artifacts, receipt.nodeFile), image);
      fs.writeFileSync(
        path.join(artifacts, `build-receipt.${target}.json`),
        JSON.stringify(receipt),
      );
      const file = path.join(artifacts, entry);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (kind === "directory") fs.mkdirSync(file);
      else if (kind === "link") {
        const outside = path.join(temporary, "outside");
        fs.mkdirSync(outside);
        fs.symlinkSync(outside, file, "junction");
      } else fs.writeFileSync(file, "foreign artifact");
      assert.throws(
        () => stageProvider(root, artifacts, path.join(temporary, "stage"), source, target),
        expected,
        `${entry}: ${kind}`,
      );
    } finally {
      fs.rmSync(temporary, { recursive: true, force: true });
    }
  }
});
void test("source, release, target, physical image and same-build token mismatches fail closed", () => {
  const target = "x86_64-unknown-linux-gnu";
  const { image, receipt } = artifact(target);
  checkBuildReceipt(receipt, image, source, version, target);
  for (const changed of [
    { source: "c".repeat(40) },
    { releaseVersion: "0.473.0" },
    { rustTarget: "aarch64-apple-darwin" },
    { nodeFile: "../other.node" },
    { bytes: image.length + 1 },
    { sha256: "d".repeat(64) },
    { nativeBuildToken: "e".repeat(32) },
    { nativeBuildToken: "bad" },
    { schema: "unknown" },
  ])
    assert.throws(() =>
      checkBuildReceipt({ ...receipt, ...changed } as BuildReceipt, image, source, version, target),
    );
  assert.throws(() =>
    checkBuildReceipt(receipt, Buffer.from("different physical build"), source, version, target),
  );
  assert.throws(() => checkBuildReceipt(receipt, image, source, version, "unknown"));
});
void test("a release rerun accepts the receipt built for the pinned candidate, not a moved HEAD", () => {
  const target = "x86_64-unknown-linux-gnu";
  // Run 41638269416: native artifacts were built for babd327; the rerun resolved 5c574b.
  const pinned = "babd327388128b1f1e96c949453a014fbb4038fd";
  const moved = "5c574b658a1ace2a2ec209c3974a6969d79b8c56";
  const foreign = "f".repeat(40);
  const image = Buffer.from(`controlled test image for ${target}: ${token}`);
  const receipt: BuildReceipt = {
    schema: "vize.nativeBuildReceipt.v1",
    source: pinned,
    releaseVersion: version,
    rustTarget: target,
    nodeFile: targets[target].node,
    bytes: image.length,
    sha256: digest(image),
    nativeBuildToken: token,
  };
  checkBuildReceipt(receipt, image, moved, version, target, pinned);
  for (const changed of [{ source: moved }, { source: foreign }, { sha256: "d".repeat(64) }])
    assert.throws(() =>
      checkBuildReceipt(
        { ...receipt, ...changed } as BuildReceipt,
        image,
        moved,
        version,
        target,
        pinned,
      ),
    );
  assert.throws(() => checkBuildReceipt(receipt, image, moved, version, target));
  assert.throws(() =>
    checkBuildReceipt(receipt, image, moved, version, target, "refs/release-candidates/moved"),
  );
  assert.equal(pinnedReleaseCandidate({ VIZE_RELEASE_CANDIDATE_SHA: pinned }), pinned);
  assert.equal(pinnedReleaseCandidate({}), undefined);
  assert.equal(pinnedReleaseCandidate({ VIZE_RELEASE_CANDIDATE_SHA: "" }), undefined);
  assert.throws(() => pinnedReleaseCandidate({ VIZE_RELEASE_CANDIDATE_SHA: pinned.slice(0, 12) }));
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vize-pinned-receipt-"));
  try {
    const artifacts = path.join(temporary, "artifacts");
    fs.mkdirSync(artifacts);
    fs.writeFileSync(path.join(artifacts, receipt.nodeFile), image);
    fs.writeFileSync(path.join(artifacts, `build-receipt.${target}.json`), JSON.stringify(receipt));
    const provider = stageProvider(
      root,
      artifacts,
      path.join(temporary, "stage"),
      moved,
      target,
      pinned,
    );
    assert.equal(provider.source, pinned);
    assert.equal(
      JSON.parse(fs.readFileSync(path.join(temporary, "stage", "build.json"), "utf8")).source,
      pinned,
    );
    fs.writeFileSync(
      path.join(artifacts, `build-receipt.${target}.json`),
      JSON.stringify({ ...receipt, source: moved }),
    );
    assert.throws(() =>
      stageProvider(root, artifacts, path.join(temporary, "foreign"), moved, target, pinned),
    );
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
void test("a native image past 100MB stages and passes the bundled loader's integrity gate", () => {
  // Release run 47373150985: the win32-x64 image (99,658,752 bytes at v0.839.0) passed
  // 100,000,000 bytes. Packaging refused it, and the shipped loader held the same bound.
  const require = createRequire(import.meta.url);
  const target = "x86_64-pc-windows-msvc",
    node = targets[target].node;
  assert.equal(nativeImageMaximum, 140_000_000);
  assert.equal(
    require(path.join(root, "npm/typescript-plugin/provider.cjs")).nativeImageLimit,
    nativeImageMaximum,
  );
  // Stage an image of this size into an authenticated extension layout and report
  // how far the bundled loader gets with it.
  const loaderError = (bytes: number) => {
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vize-provider-image-bound-"));
    try {
      const artifacts = path.join(temporary, "artifacts"),
        extension = path.join(temporary, "extension"),
        plugin = path.join(extension, "node_modules/@vizejs/typescript-vue-plugin");
      fs.mkdirSync(artifacts);
      fs.mkdirSync(plugin, { recursive: true });
      const image = Buffer.alloc(bytes);
      image.write(`controlled test image for ${target}: ${token}`);
      const receipt: BuildReceipt = {
        schema: "vize.nativeBuildReceipt.v1",
        source,
        releaseVersion: version,
        rustTarget: target,
        nodeFile: node,
        bytes,
        sha256: digest(image),
        nativeBuildToken: token,
      };
      fs.writeFileSync(path.join(artifacts, node), image);
      fs.writeFileSync(
        path.join(artifacts, `build-receipt.${target}.json`),
        JSON.stringify(receipt),
      );
      const staged = stageProvider(
        root,
        artifacts,
        path.join(extension, "native/typescript-projection"),
        source,
        target,
      );
      assert.equal(staged.files.find((entry) => entry.path === node)?.bytes, bytes);
      for (const name of ["provider.cjs", "package.json"])
        fs.copyFileSync(path.join(root, "npm/typescript-plugin", name), path.join(plugin, name));
      fs.writeFileSync(
        path.join(extension, "package.json"),
        JSON.stringify({
          name: "vize",
          publisher: "ubugeeei",
          version,
          main: "./dist/extension.cjs",
          contributes: { typescriptServerPlugins: [{ name: "@vizejs/typescript-vue-plugin" }] },
        }),
      );
      const { error } = require(path.join(plugin, "provider.cjs")).loadNative(temporary);
      return String(error)
        .replaceAll(fs.realpathSync(temporary), "<root>")
        .replaceAll(temporary, "<root>");
    } finally {
      fs.rmSync(temporary, { recursive: true, force: true });
    }
  };
  // Neither controlled image is loadable. One past the old bound must fail where a
  // small one does, in the platform loader, not in the integrity gate before it.
  const small = loaderError(1_000_000);
  assert.notEqual(small, `Bundled native provider changed: ${node}`);
  assert.equal(loaderError(100_000_001), small);
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vize-provider-image-bound-"));
  try {
    const artifacts = path.join(temporary, "artifacts");
    fs.mkdirSync(artifacts);
    const { receipt } = artifact(target);
    fs.writeFileSync(path.join(artifacts, `build-receipt.${target}.json`), JSON.stringify(receipt));
    // A sparse file: the bound is checked on the size, before any byte is read.
    fs.writeFileSync(path.join(artifacts, node), "");
    fs.truncateSync(path.join(artifacts, node), nativeImageMaximum + 1);
    assert.throws(
      () => stageProvider(root, artifacts, path.join(temporary, "stage"), source, target),
      { message: `File exceeds its bounded size policy: ${path.join(artifacts, node)}` },
    );
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
void test("authenticated VSIX layout never executes a workspace nativePath override", () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vize-vsix-provider-trust-"));
  try {
    const extension = path.join(temporary, "extension");
    const plugin = path.join(extension, "node_modules/@vizejs/typescript-vue-plugin");
    fs.mkdirSync(plugin, { recursive: true });
    for (const name of ["provider.cjs", "package.json"])
      fs.copyFileSync(path.join(root, "npm/typescript-plugin", name), path.join(plugin, name));
    const manifest = {
      name: "vize",
      publisher: "ubugeeei",
      version,
      main: "./dist/extension.cjs",
      contributes: { typescriptServerPlugins: [{ name: "@vizejs/typescript-vue-plugin" }] },
    };
    fs.writeFileSync(path.join(extension, "package.json"), JSON.stringify(manifest));
    const override = path.join(temporary, "workspace-provider.cjs"),
      marker = path.join(temporary, "executed.txt");
    fs.writeFileSync(
      override,
      `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'executed'); module.exports = {};`,
    );
    const require = createRequire(import.meta.url);
    const { loadNative } = require(path.join(plugin, "provider.cjs"));
    const universal = loadNative(temporary, override);
    assert.match(universal.error, /universal VSIX/);
    assert.equal(universal.unavailable, true);
    assert.equal(fs.existsSync(marker), false);
    manifest.version = `${version}-mismatch`;
    fs.writeFileSync(path.join(extension, "package.json"), JSON.stringify(manifest));
    // A version mismatch remains an error; it must not fall through to a
    // user-supplied module merely because the authenticated layout is broken.
    assert.match(loadNative(temporary, override).error, /versions differ/);
    assert.equal(fs.existsSync(marker), false);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
