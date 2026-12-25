import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  artifactName,
  lspArtifactName,
  mapperArtifactName,
  toolsArtifactName,
  LAUNCHER_NAME,
  platformOf,
} from "../../.x/support/github/native-cli.ts";
import {
  assertPackageOutput,
  checkBuildReceipt,
  digest,
  nativeImageLimit,
  pinnedReleaseCandidate,
  providerFiles,
  providerSizeSummary,
  regularBytes,
  stageProvider,
  targets,
  type BuildReceipt,
} from "../../.x/support/editors/typescript-provider/artifacts.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = "a".repeat(40),
  token = "b".repeat(32),
  version = JSON.parse(
    fs.readFileSync(path.join(root, "typechecker/adapters/typescript-plugin/package.json"), "utf8"),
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
void test("the packager and the shipped loader accept the same largest native image", () => {
  const loader = fs.readFileSync(
    path.join(root, "typechecker/adapters/typescript-plugin/provider.cjs"),
    "utf8",
  );
  const limits = [...loader.matchAll(/receipt\.nodeFile \? ([0-9_]+) :/gu)].map((match) =>
    Number(match[1]!.replaceAll("_", "")),
  );
  assert.deepEqual(limits, [nativeImageLimit]);
  // 0.839.0 shipped a 99.7MB Windows image; the next build crossed the former 100MB cap.
  assert.ok(nativeImageLimit >= 2 * 99_658_752);
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vize-native-image-limit-"));
  try {
    const image = path.join(temporary, "image.node");
    fs.writeFileSync(image, Buffer.alloc(16));
    assert.equal(regularBytes(image).length, 16);
    assert.equal(regularBytes(image, 16).length, 16);
    assert.throws(() => regularBytes(image, 15), /bounded size policy/u);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
void test("platform size summary distinguishes raw provider and archive headroom", () => {
  const summary = providerSizeSummary("win32-x64", 199_000_000, 51_000_000);
  assert.equal(
    summary,
    [
      "### Platform VSIX sizes (win32-x64)",
      "",
      "| Artifact | Bytes | Limit (bytes) | Remaining (bytes) |",
      "| --- | ---: | ---: | ---: |",
      "| Native add-on (uncompressed; loader limit) | 199000000 | 200000000 | 1000000 |",
      "| Platform VSIX (compressed; package budget) | 51000000 | 50000000 | -1000000 |",
      "",
      "",
    ].join("\n"),
  );
});
void test("platform outputs survive the next prepublish and cannot enter another target archive", () => {
  assertPackageOutput(root, path.join(root, ".artifacts/vscode/vize-linux-x64.vsix"));
  for (const output of ["dist/vize-linux-x64.vsix", "vize-win32-x64.vsix", "native/prior.vsix"])
    assert.throws(() =>
      assertPackageOutput(root, path.join(root, "language_tools/editors/vscode", output)),
    );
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
          fs.readFileSync(path.join(root, "ffi/node", name)),
        );
    }
    fs.mkdirSync(path.join(artifacts, "cli"));
    fs.mkdirSync(path.join(artifacts, "launcher"));
    for (const target of Object.keys(targets)) {
      const platform = platformOf(target);
      for (const name of [
        artifactName(platform),
        toolsArtifactName(platform),
        lspArtifactName(platform),
        mapperArtifactName(platform),
      ])
        fs.writeFileSync(path.join(artifacts, "cli", name), "controlled executable");
    }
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
    for (const name of ["vize-tools-foreign", "vize-tools-linux-x64-musl.exe"]) {
      const unknown = path.join(artifacts, "cli", name);
      fs.writeFileSync(unknown, "unregistered companion");
      assert.throws(
        () =>
          stageProvider(
            root,
            artifacts,
            path.join(temporary, "foreign-tools"),
            source,
            "x86_64-unknown-linux-gnu",
          ),
        /Unexpected native companion artifact/u,
      );
      fs.unlinkSync(unknown);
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
    ["cli/vize-lsp-linux-x64-gnu.exe", "file", /Unexpected native companion artifact/],
    ["cli/vize-lsp-win32-arm64-msvc.exe", "link", /physical regular file/],
    ["cli/foreign", "file", /Unexpected native companion artifact/],
    ["cli/vize-content-mapper-foreign", "file", /Unexpected native companion artifact/],
    ["cli/vize-content-mapper-linux-x64-gnu", "directory", /physical regular file/],
    ["cli/vize-content-mapper-linux-x64-gnu", "link", /physical regular file/],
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
void test("authenticated VSIX layout never executes a workspace nativePath override", () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vize-vsix-provider-trust-"));
  try {
    const extension = path.join(temporary, "extension");
    const plugin = path.join(extension, "node_modules/@vizejs/typescript-vue-plugin");
    fs.mkdirSync(plugin, { recursive: true });
    for (const name of ["provider.cjs", "package.json"])
      fs.copyFileSync(
        path.join(root, "typechecker/adapters/typescript-plugin", name),
        path.join(plugin, name),
      );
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
    // A prerelease extension has a numeric version and names its release apart.
    const installed = (versions: object): string => {
      fs.writeFileSync(
        path.join(extension, "package.json"),
        JSON.stringify({ ...manifest, ...versions }),
      );
      return loadNative(temporary, override).error;
    };
    assert.match(installed({ version: "0.1000.1", releaseVersion: version }), /universal VSIX/);
    assert.match(installed({ version, releaseVersion: "1.0.0-alpha.1" }), /versions differ/);
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});
