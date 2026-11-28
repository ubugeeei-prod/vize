import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { git, runtimeName } from "./authority.ts";
import type { GeneratedSourceReceipt } from "../../github/generated-napi-source.ts";
import { verifyGeneratedSourceReceipts } from "./source-custody.ts";
import {
  assertPublishEntrypointsExist,
  readPackageJson,
} from "../smoke_release_install/manifest.ts";

export interface Image {
  readonly bytes: number;
  readonly sha256: string;
}
export interface FileImage extends Image {
  readonly file: string;
}
export interface CompilerReceipt extends Image {
  readonly schema: "vize.nativeBuildReceipt.v1";
  readonly source: string;
  readonly releaseVersion: string;
  readonly rustTarget: "x86_64-unknown-linux-gnu";
  readonly nodeFile: "vize-vitrine.linux-x64-gnu.node";
  readonly nativeBuildToken: string;
}
export interface RuntimeReceipt {
  readonly format: "vize.native-runtime.producer";
  readonly formatVersion: 1;
  readonly source: string;
  readonly directory: string;
  readonly compiler: CompilerReceipt;
  readonly generatedSources: readonly GeneratedSourceReceipt[];
  readonly manifest: Image;
  readonly manifestState: "before-publish-preparation";
  readonly files: readonly FileImage[];
}

export function image(value: Uint8Array): Image {
  return { bytes: value.byteLength, sha256: createHash("sha256").update(value).digest("hex") };
}

export function fileImage(file: string): Image {
  assert(
    lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink(),
    `regular runtime artifact required: ${file}`,
  );
  return image(readFileSync(file));
}

/** Bound the complete restored product, including Swift and source files beyond JS exports. */
export function files(directory: string): FileImage[] {
  const result: FileImage[] = [];
  function walk(relative: string) {
    for (const entry of readdirSync(path.join(directory, relative), { withFileTypes: true })) {
      assert(!entry.isSymbolicLink(), "runtime artifacts cannot contain symlinks");
      const file = path.posix.join(relative, entry.name);
      assert(!file.split("/").includes("node_modules"));
      if (entry.isDirectory()) walk(file);
      else result.push({ file, ...fileImage(path.join(directory, file)) });
      assert(result.length <= 4096, "bounded runtime artifact file inventory required");
    }
  }
  walk("");
  assert(result.reduce((total, value) => total + value.bytes, 0) <= 64 * 1024 * 1024);
  return result.sort((left, right) =>
    left.file < right.file ? -1 : left.file > right.file ? 1 : 0,
  );
}

export function compiler(
  receipt: CompilerReceipt,
  nativeFile: string,
  source: string,
  version: string,
) {
  assert.equal(receipt.schema, "vize.nativeBuildReceipt.v1");
  assert.equal(receipt.source, source);
  assert.equal(receipt.releaseVersion, version);
  assert.equal(receipt.rustTarget, "x86_64-unknown-linux-gnu");
  assert.equal(receipt.nodeFile, "vize-vitrine.linux-x64-gnu.node");
  assert.match(receipt.nativeBuildToken, /^[a-f0-9]{32}$/);
  assert.deepEqual(fileImage(nativeFile), { bytes: receipt.bytes, sha256: receipt.sha256 });
  assert(readFileSync(nativeFile).includes(Buffer.from(receipt.nativeBuildToken)));
}

export function verifySource(packageRoot: string, source: string, directory: string) {
  const tracked = git(["ls-tree", "-r", "--name-only", source, "--", directory])
    .toString()
    .trim()
    .split("\n");
  assert(tracked.length > 0);
  for (const file of tracked) {
    assert(file.startsWith(directory + "/"));
    const relative = file.slice(directory.length + 1);
    assert.deepEqual(
      fileImage(path.join(packageRoot, relative)),
      image(git(["show", `${source}:${file}`])),
      file,
    );
  }
}

/** A missing, mixed-source, changed, or incomplete SDK artifact always refuses staging. */
export function verifyRuntime(
  packageRoot: string,
  receipt: RuntimeReceipt,
  source: string,
  directory: string,
) {
  assert.equal(receipt.format, "vize.native-runtime.producer");
  assert.equal(receipt.formatVersion, 1);
  assert.equal(receipt.source, source);
  assert.equal(receipt.directory, directory);
  assert.equal(receipt.manifestState, "before-publish-preparation");
  assert.deepEqual(files(packageRoot), receipt.files);
  assert.deepEqual(fileImage(path.join(packageRoot, "package.json")), receipt.manifest);
  const manifest = JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8")) as {
    name: string;
    version: string;
    metadata: { vize: { stability: string } };
  };
  assert.equal(manifest.name, runtimeName);
  assert.equal(manifest.version, receipt.compiler.releaseVersion);
  verifyGeneratedSourceReceipts(
    receipt.generatedSources,
    receipt.compiler,
    source,
    manifest.version,
  );
  assert.equal(manifest.metadata.vize.stability, "experimental");
  assertPublishEntrypointsExist(packageRoot, readPackageJson(packageRoot));
  verifySource(packageRoot, source, directory);
  const primitives = JSON.parse(
    readFileSync(path.join(packageRoot, "dist/sfc-build.json"), "utf8"),
  ) as {
    compilerBuildToken: string;
    sources: readonly { file: string; sha256: string }[];
  };
  assert.equal(primitives.compilerBuildToken, receipt.compiler.nativeBuildToken);
  assert.equal(primitives.sources.length, 3);
  assert.deepEqual(primitives.sources.map((entry) => entry.file).sort(), [
    "src/components/NativeButton.vue",
    "src/components/NativeText.vue",
    "src/components/NativeView.vue",
  ]);
  for (const entry of primitives.sources) {
    assert.match(entry.file, /^src\/components\/Native(?:View|Text|Button)\.vue$/);
    assert.equal(fileImage(path.join(packageRoot, entry.file)).sha256, entry.sha256);
  }
}
