import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
export function read(command: string, args: string[]) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trimEnd();
}
export function fileManifest(paths: string[]) {
  return Object.fromEntries(
    paths.flatMap((file) => {
      const stat = fs.lstatSync(file);
      if (stat.isSymbolicLink())
        return [[file, `symlink:${sha(Buffer.from(fs.readlinkSync(file)))}`]];
      return stat.isFile() ? [[file, sha(fs.readFileSync(file))]] : [];
    }),
  );
}
export function assertPklVersion(version: string) {
  assert.match(version, /(?:^|\s)0\.27\.2(?:\s|$)/u);
}
export function originalPkl(
  root: string,
  files: string[],
  observe: (value: unknown) => void = () => {},
) {
  assert.equal(process.env.VIZE_COVERAGE_CARGO, undefined, "original Cargo command");
  const ancestors = new Set<string>();
  for (const file of files.filter(
    (file) => file.startsWith("tests/fixtures/") && file.endsWith(".pkl"),
  )) {
    let current = path.dirname(path.resolve(root, file));
    for (;;) {
      ancestors.add(current);
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  assert.ok(ancestors.has(root) && ancestors.has(path.join(root, "tests")));
  for (const ancestor of ancestors)
    for (const name of ["node_modules/.bin/pkl", "node_modules/@pkl-community/pkl/pkl"]) {
      assert.equal(
        fs.existsSync(path.join(ancestor, name)),
        false,
        "original global Pkl must not be shadowed",
      );
    }
  const command = read("sh", ["-c", "command -v pkl"]);
  const version = read(command, ["--version"]);
  const realpath = fs.realpathSync(command);
  observe({
    stage: "command",
    command,
    realpath,
    version,
    platform: process.platform,
    arch: process.arch,
  });
  assertPklVersion(version);
  assert.equal(process.platform, "linux");
  assert.equal(process.arch, "x64");
  const require = createRequire(realpath);
  const packageFile = require.resolve("../package.json");
  const packageBytes = fs.readFileSync(packageFile);
  const wrapper = JSON.parse(packageBytes.toString()) as { name: string; version: string };
  const launcherSha = sha(fs.readFileSync(realpath));
  observe({
    stage: "wrapper",
    packageFile,
    wrapper,
    packageSha256: sha(packageBytes),
    launcherSha256: launcherSha,
  });
  assert.equal(wrapper.name, "@pkl-community/pkl");
  assert.equal(wrapper.version, "0.27.2");
  // Published 0.27.2 launcher/loader bytes, verified against the npm tarball SRI.
  assert.equal(launcherSha, "bc1762c2be234fba61e7b2b9d208186375deafb76360aec20b5ebb1f764ad3d0");
  const loaderPath = require.resolve("./index.js");
  observe({ stage: "loader", loaderPath, sha256: sha(fs.readFileSync(loaderPath)) });
  assert.equal(
    sha(fs.readFileSync(loaderPath)),
    "2c7c30b96f0958976990005479a5a11b8156517941d04ffdb518bda4ef64067b",
  );
  const loader = require("./index.js") as { getExePath: () => string };
  assert.equal(typeof loader.getExePath, "function");
  const nativePath = fs.realpathSync(loader.getExePath());
  assert.equal(
    nativePath,
    fs.realpathSync(require.resolve("@pkl-community/pkl-linux-x64/bin/pkl")),
  );
  const nativePackageFile = require.resolve("@pkl-community/pkl-linux-x64/package.json");
  const nativePackageBytes = fs.readFileSync(nativePackageFile);
  const nativePackage = JSON.parse(nativePackageBytes.toString()) as {
    name: string;
    version: string;
  };
  assert.equal(nativePackage.name, "@pkl-community/pkl-linux-x64");
  assert.equal(nativePackage.version, "0.27.2");
  const nativeBytes = fs.readFileSync(nativePath);
  observe({
    stage: "native",
    nativePath,
    bytes: nativeBytes.length,
    sha256: sha(nativeBytes),
    nativePackageFile,
    nativePackage,
    nativePackageSha256: sha(nativePackageBytes),
  });
  assert.equal(nativeBytes.subarray(0, 6).toString("hex"), "7f454c460201");
  assert.equal(nativeBytes.readUInt16LE(18), 62);
  assert.equal(read(nativePath, ["--version"]), version);
  return {
    path: command,
    realpath,
    version,
    sha256: launcherSha,
    checksum_scope: "sha256 above binds the JS launcher; native image is bound separately",
    wrapper_package: { path: packageFile, ...wrapper, sha256: sha(packageBytes) },
    loader: { path: loaderPath, sha256: sha(fs.readFileSync(loaderPath)) },
    native: {
      realpath: nativePath,
      bytes: nativeBytes.length,
      sha256: sha(nativeBytes),
      format: "ELF64 little-endian x86_64",
      package: { path: nativePackageFile, ...nativePackage, sha256: sha(nativePackageBytes) },
    },
    checked_ancestors: [...ancestors].sort(),
  };
}
function pklObserver(out: string, phase: "before" | "after") {
  return (value: unknown) =>
    fs.appendFileSync(
      path.join(out, "pkl-candidates.jsonl"),
      JSON.stringify({ phase, value }) + "\n",
    );
}
function pklFiles(pkl: ReturnType<typeof originalPkl>) {
  return [
    ["pkl-launcher.js", pkl.realpath, pkl.sha256],
    ["pkl-loader.js", pkl.loader.path, pkl.loader.sha256],
    ["pkl-wrapper-package.json", pkl.wrapper_package.path, pkl.wrapper_package.sha256],
    ["pkl-native-package.json", pkl.native.package.path, pkl.native.package.sha256],
    ["pkl-native", pkl.native.realpath, pkl.native.sha256],
  ] as const;
}
export function capturePkl(root: string, files: string[], out: string) {
  const pkl = originalPkl(root, files, pklObserver(out, "before"));
  fs.writeFileSync(path.join(out, "pkl.json"), JSON.stringify(pkl, null, 2) + "\n");
  for (const [name, source, expected] of pklFiles(pkl)) {
    fs.copyFileSync(source, path.join(out, name));
    assert.equal(sha(fs.readFileSync(path.join(out, name))), expected);
  }
}
/** A provider failure must preserve the original product failure and remaining receipts. */
export function recheckPkl(root: string, files: string[], out: string): boolean {
  try {
    const after = originalPkl(root, files, pklObserver(out, "after"));
    fs.writeFileSync(path.join(out, "pkl-after.json"), JSON.stringify(after, null, 2) + "\n");
    assert.deepEqual(after, JSON.parse(fs.readFileSync(path.join(out, "pkl.json"), "utf8")));
    for (const [name, , expected] of pklFiles(after))
      assert.equal(sha(fs.readFileSync(path.join(out, name))), expected);
    return true;
  } catch (error) {
    fs.writeFileSync(
      path.join(out, "pkl-after-failure.json"),
      JSON.stringify({ error: error instanceof Error ? error.message : String(error) }, null, 2) +
        "\n",
    );
    return false;
  }
}
type Identity = {
  sourceRevision: string;
  binaryPath: string;
  binarySha256: string;
  cliVersion: string;
};
export async function verifyCli(root: string, source: string) {
  const tools = (await import(
    pathToFileURL(path.join(root, "tests/differential/build-receipt.ts")).href
  )) as {
    expectedBuildIdentity(root: string): Identity;
    validateBuildReceipt(receipt: unknown, expected: Identity, recipe: string): void;
  };
  const expected = tools.expectedBuildIdentity(root);
  assert.equal(expected.sourceRevision, source);
  assert.equal(expected.binaryPath, "target/ci/vize");
  const binary = path.join(root, expected.binaryPath);
  const receipt: unknown = JSON.parse(fs.readFileSync(`${binary}.differential-build.json`, "utf8"));
  tools.validateBuildReceipt(
    receipt,
    expected,
    "cargo build --profile ci -p vize --features legacy",
  );
  return {
    ...expected,
    absolutePath: binary,
    bytes: fs.statSync(binary).size,
    buildReceipt: receipt,
  };
}
export function coverageImage(root: string, source: string) {
  const binary = path.join(root, "target/ci/coverage");
  assert.ok(fs.statSync(binary).isFile(), "actual original coverage executable");
  return {
    source,
    binary,
    sha256: sha(fs.readFileSync(binary)),
    bytes: fs.statSync(binary).size,
    recipe: "cargo run --profile ci -p vize_test_runner --bin coverage",
    profile: "ci",
  };
}
