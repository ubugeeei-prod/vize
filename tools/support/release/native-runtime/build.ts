import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { authority } from "./authority.ts";
import {
  compiler,
  fileImage,
  files,
  verifyRuntime,
  type CompilerReceipt,
  type RuntimeReceipt,
} from "./custody.ts";
import { readGeneratedSourceCustody, verifyCurrentGeneratedSources } from "./source-custody.ts";

const [receiptFile, artifact, generatedSourceArtifact] = process.argv.slice(2);
assert(
  receiptFile && artifact && generatedSourceArtifact,
  "native receipt, owned SDK directory and immutable generated-source artifact required",
);
assert.equal(process.platform, "linux");
assert.equal(process.arch, "x64");
const selected = authority();
assert(selected.directory, "the canonical release must declare the experimental runtime");
const manifest = JSON.parse(
  readFileSync(path.join(selected.directory, "package.json"), "utf8"),
) as { version: string };
const receipt = JSON.parse(readFileSync(receiptFile, "utf8")) as CompilerReceipt;
const nativeFile = path.resolve(path.dirname(receiptFile), receipt.nodeFile);
compiler(receipt, nativeFile, selected.source, manifest.version);
const generatedSources = readGeneratedSourceCustody(
  receiptFile,
  receipt,
  selected.source,
  manifest.version,
  generatedSourceArtifact,
);
const installedImage = path.resolve("npm/native", receipt.nodeFile);
copyFileSync(nativeFile, installedImage);
const require = createRequire(path.resolve("npm/native/package.json"));
const native = require("./index.js") as { getNativeBuildToken(): string };
assert.equal(native.getNativeBuildToken(), receipt.nativeBuildToken);
const loaded = Object.keys(require.cache).filter(
  (file) => file.endsWith(".node") && file.includes("vize"),
);
assert.deepEqual(
  loaded.map((file) => realpathSync(file)),
  [realpathSync(installedImage)],
);

for (const directory of ["npm/marquette", "npm/builder/vite", selected.directory]) {
  const result = spawnSync("vp", ["run", "--filter", `./${directory}`, "build"], {
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `normal package build failed: ${directory}`);
}
compiler(receipt, installedImage, selected.source, manifest.version);
const packageRoot = path.resolve(artifact, "package");
mkdirSync(artifact, { recursive: true });
cpSync(selected.directory, packageRoot, {
  recursive: true,
  filter: (file) =>
    !path
      .relative(selected.directory!, file)
      .split(path.sep)
      .some((part) => ["node_modules", ".build", ".swiftpm"].includes(part)),
});
const product: RuntimeReceipt = {
  format: "vize.native-runtime.producer",
  formatVersion: 1,
  source: selected.source,
  directory: selected.directory,
  compiler: receipt,
  generatedSources,
  manifest: fileImage(path.join(packageRoot, "package.json")),
  files: files(packageRoot),
  manifestState: "before-publish-preparation",
};
verifyRuntime(packageRoot, product, selected.source, selected.directory);
writeFileSync(path.join(artifact, "receipt.json"), JSON.stringify(product, null, 2) + "\n");
verifyCurrentGeneratedSources(generatedSources);
console.log(
  JSON.stringify({
    source: product.source,
    directory: product.directory,
    compiler: product.compiler,
    manifest: product.manifest,
    files: product.files,
    artifact,
  }),
);
